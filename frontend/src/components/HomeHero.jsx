import { useEffect, useRef } from 'react'
import {
  HOURGLASS_DOTS,
  HOURGLASS_NECK_COL,
  HOURGLASS_NECK_ROW,
} from './hourglassMatrix'
import HeroHalftoneField from './HeroHalftoneField'
import '../styles/home-hero.css'

const LEVELS = 24
const STATIC_TIME = 2.6
// Original hero video (shaderopt-*.webm) geometry with object-fit: cover.
const SOURCE_VIDEO_WIDTH = 1860
const SOURCE_VIDEO_HEIGHT = 962
const SOURCE_VIDEO_CELL = 7
const SOURCE_NECK_OFFSET_Y = 51

function lerp(a, b, t) {
  return a + (b - a) * t
}

function buildDotAtlas(spritePx, light) {
  const atlas = document.createElement('canvas')
  atlas.width = spritePx * LEVELS
  atlas.height = spritePx
  const ctx = atlas.getContext('2d')
  if (!ctx) return atlas

  const half = spritePx * 0.5

  for (let i = 0; i < LEVELS; i++) {
    const t = (i + 1) / LEVELS
    const radius = spritePx * (0.115 + 0.215 * Math.pow(t, 0.78))
    let r
    let g
    let b
    let alpha

    if (light) {
      if (t < 0.5) {
        const k = t * 2
        r = Math.round(lerp(96, 16, k))
        g = Math.round(lerp(154, 106, k))
        b = Math.round(lerp(224, 218, k))
      } else {
        const k = (t - 0.5) * 2
        r = Math.round(lerp(16, 0, k))
        g = Math.round(lerp(106, 74, k))
        b = Math.round(lerp(218, 178, k))
      }
      alpha = 0.36 + 0.6 * Math.pow(t, 0.82)
    } else {
      if (t < 0.55) {
        const k = t / 0.55
        r = Math.round(lerp(8, 20, k))
        g = Math.round(lerp(36, 20, k))
        b = Math.round(lerp(88, 100, k))
      } else {
        const k = (t - 0.75) / 0.2
        r = Math.round(lerp(14, 28, k))
        g = Math.round(lerp(70, 80, k))
        b = Math.round(lerp(140, 130, k))
      }
      alpha = 0.26 + 0.68 * Math.pow(t, 0.88)
    }

    ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`
    ctx.beginPath()
    ctx.arc(i * spritePx + half, half, radius, 0, Math.PI * 2)
    ctx.fill()
  }

  return atlas
}

export default function HomeHero({ onEnter, label, theme }) {
  const sectionRef = useRef(null)
  const canvasRef = useRef(null)
  const light = theme === 'light'

  useEffect(() => {
    const section = sectionRef.current
    const canvas = canvasRef.current
    if (!section || !canvas) return undefined

    const ctx = canvas.getContext('2d', { alpha: false })
    if (!ctx) return undefined

    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
    const bgFill = light ? '#f5f6fa' : '#050508'

    let width = 0
    let height = 0
    let dpr = 1
    let cell = 7
    let spritePx = 14
    let cols = 0
    let rows = 0
    let offsetX = 0
    let offsetY = 0
    let centerCol = 0
    let hgCol0 = 0
    let hgRow0 = 0
    let waistRow = 0
    let contourCount = 7
    let depthSpan = 7.4
    let reliefAmp = 7.8
    let colScale = 56
    let atlas = null
    let grid = new Float32Array(0)
    let dirty = new Int32Array(0)

    let rafId = 0
    let visible = true
    let lastTime = 0
    let elapsed = STATIC_TIME

    const art = canvas.parentElement || section

    function configure() {
      const rect = art.getBoundingClientRect()
      width = Math.max(1, Math.round(rect.width))
      height = Math.max(1, Math.round(rect.height))
      dpr = Math.min(window.devicePixelRatio || 1, 2)

      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

      // Match the exact object-fit: cover scale and placement of the original 1860x962 hero hourglass.
      const mobile = width < 640
      const coverScale = Math.max(width / SOURCE_VIDEO_WIDTH, height / SOURCE_VIDEO_HEIGHT)
      cell = Math.max(3.5, SOURCE_VIDEO_CELL * coverScale)
      spritePx = Math.max(10, Math.ceil(cell * dpr))

      cols = Math.ceil(width / cell) + 4
      rows = Math.ceil(height / cell) + 4

      centerCol = Math.floor(cols * 0.5)
      hgCol0 = centerCol - HOURGLASS_NECK_COL
      offsetX = width * 0.5 - (centerCol + 0.5) * cell

      const baseOffsetY = (height - rows * cell) * 0.5
      const targetWaistY = height * 0.5 + SOURCE_NECK_OFFSET_Y * coverScale
      waistRow = Math.round((targetWaistY - baseOffsetY) / cell - 0.5)
      hgRow0 = waistRow - HOURGLASS_NECK_ROW
      offsetY = targetWaistY - (waistRow + 0.5) * cell

      // Topographic contour ribbon geometry scaled naturally for desktop & mobile.
      contourCount = mobile ? 6 : 7
      colScale = mobile ? 36 : 52
      depthSpan = mobile ? 5.6 : 7.4
      reliefAmp = mobile ? 10.2 : 15.2

      const total = cols * rows
      grid = new Float32Array(total)
      dirty = new Int32Array(total)
      atlas = buildDotAtlas(spritePx, light)
    }

    function evalTerrain(u, v, t) {
      // Domain warp that sways back and forth instead of sliding one way.
      const wu = u
        + 0.24 * Math.sin(u * 0.95 + v * 0.65) * Math.cos(t * 0.27)
        + 0.12 * Math.cos(u * 0.58 - v * 0.78 + t * 0.19)

      // Counter-propagating swells: one travels right, one travels left, at different speeds.
      // Their interference makes the relief morph in place (crests rise, fall and split)
      // rather than translating as a rigid conveyor.
      const rightward = Math.sin(wu * 1.62 + v * 1.38 - t * 0.38)
      const leftward = Math.sin(wu * 1.34 - v * 1.12 + t * 0.314 + 0.9)

      // Standing swell: fixed nodes whose amplitude breathes, so the surface heaves vertically.
      const standing = Math.sin(wu * 2.2 + v * 0.6 + 0.7) * Math.cos(t * 0.52 + v * 0.8)

      // Slow carrier sways left/right around its rest position (zero net drift).
      const carrier = Math.sin(wu * 0.78 + 0.6 * Math.sin(t * 0.17) + 0.5)

      // Sculpted dune crest whose phase oscillates, so ridges sharpen and soften in place.
      const crestWave = Math.sin(wu * 1.18 + v * 0.95 + 0.9 * Math.sin(t * 0.23 + v))
      const dune = (1 - Math.sqrt(crestWave * crestWave + 0.04)) * 2 - 1

      return 0.3 * rightward + 0.3 * leftward + 0.24 * standing + 0.2 * carrier + 0.2 * dune
    }

    function renderFrame(t) {
      if (!atlas || cols === 0 || rows === 0) return

      ctx.fillStyle = bgFill
      ctx.fillRect(0, 0, width, height)

      let dirtyCount = 0
      const ribbonThemeScale = light ? 0.92 : 0.98
      const hgThemeScale = light ? 0.98 : 0.98
      const slopeNorm = colScale * 0.48

      // 1. Render parallel topographic contour filaments back-to-front across the full width.
      for (let k = 0; k < contourCount; k++) {
        const frac = contourCount > 1 ? k / (contourCount - 1) : 0.5
        const v = frac * 2 - 1 // -1 (rear contour) .. +1 (front contour)

        // Perspective depth layering, with a slow breathing so contours drift apart and back together.
        const breathe = 1 + 0.14 * Math.sin(t * 0.41 + k * 0.9)
        const perspectiveY = (v + 0.16 * v * v) * depthSpan * breathe
        // Graduated front-to-back presence reinforces 3D depth while every contour stays continuous.
        const depthWeight = 0.46 + 0.54 * Math.pow(frac, 0.75) * (1 - 0.12 * Math.max(0, v))
        const baseHalfW = 0.86 + 0.18 * frac

        // Inner flow: luminous currents stream along each filament. Neighbouring contours flow in
        // opposite directions at different speeds, so motion reads inside the band, not as a slide.
        const flowDir = k % 2 === 0 ? 1 : -1
        const flowSpeed = 0.9 + 0.22 * k
        const flowPhase = k * 2.17

        let prevH = evalTerrain((-1 - centerCol) / colScale, v, t)

        for (let c = 0; c < cols; c++) {
          const u = (c - centerCol) / colScale
          const h = evalTerrain(u, v, t)
          const slope = (h - prevH) * slopeNorm
          prevH = h

          const yc = waistRow + perspectiveY - h * reliefAmp

          // Two interleaved stream pulses along the filament (long swell + shorter glints).
          const streamA = 0.5 + 0.5 * Math.sin(u * 3.1 - flowDir * t * flowSpeed + flowPhase)
          const streamB = 0.5 + 0.5 * Math.sin(u * 7.4 - flowDir * t * flowSpeed * 1.65 + flowPhase * 1.3)
          const flow = 0.62 + 0.26 * streamA * streamA + 0.18 * streamB * streamB * streamB

          // Elevation + windward slope shading illuminate sculpted crests and deepen troughs.
          const crestLift = Math.max(0, Math.min(1, 0.46 + h * 0.52))
          const directional = Math.max(-0.24, Math.min(0.32, -slope * 0.36))
          const strength = Math.max(
            0.22,
            Math.min(1, (0.38 + 0.52 * crestLift + directional) * depthWeight * flow),
          ) * ribbonThemeScale

          const hw = baseHalfW + 0.2 * crestLift

          let rStart = Math.ceil(yc - hw)
          let rEnd = Math.floor(yc + hw)
          if (rStart < 0) rStart = 0
          if (rEnd >= rows) rEnd = rows - 1

          for (let r = rStart; r <= rEnd; r++) {
            const norm = Math.abs(r - yc) / hw
            if (norm >= 1) continue
            const cosVal = Math.cos(norm * Math.PI * 0.5)
            const val = strength * cosVal * Math.sqrt(cosVal)
            if (val < 0.045) continue

            const idx = r * cols + c
            const prev = grid[idx]
            if (prev === 0) {
              dirty[dirtyCount++] = idx
              grid[idx] = val
            } else {
              // Compressed contours on steep slopes naturally brighten into sculpted ridge highlights.
              const combined = prev + val * (1 - prev) * 0.58
              grid[idx] = combined > 1 ? 1 : combined
            }
          }
        }
      }

      // 2. Composite the exact Agenda UnB hourglass onto the same unified lattice.
      for (let i = 0; i < HOURGLASS_DOTS.length; i++) {
        const dot = HOURGLASS_DOTS[i]
        const c = hgCol0 + dot[0]
        const r = hgRow0 + dot[1]
        if (c < 0 || c >= cols || r < 0 || r >= rows) continue

        let val = dot[2] * hgThemeScale
        if (dot[3] === 1) {
          // Subtle continuous falling sand pulses gliding down the neck stream.
          const pulse = 0.78 + 0.22 * (0.5 + 0.5 * Math.sin(dot[1] * 0.62 - t * 5.4))
          val *= pulse
        } else {
          // Delicate ambient sheen so the glass & sand feel quietly alive.
          val *= 0.92 + 0.08 * Math.sin(t * 1.05 + dot[1] * 0.075)
        }

        const idx = r * cols + c
        const prev = grid[idx]
        if (prev === 0) {
          dirty[dirtyCount++] = idx
          grid[idx] = val
        } else {
          const blended = val > prev * 0.78 ? val + prev * 0.14 : prev * 0.85 + val * 0.25
          grid[idx] = blended > 1 ? 1 : blended
        }
      }

      // 3. Draw only active cells from the pre-rendered DPR dot atlas and clear buffer.
      for (let i = 0; i < dirtyCount; i++) {
        const idx = dirty[i]
        const val = grid[idx]
        grid[idx] = 0
        if (val < 0.045) continue

        const level = Math.min(LEVELS - 1, Math.floor(val * LEVELS))
        const r = Math.floor(idx / cols)
        const c = idx - r * cols
        ctx.drawImage(
          atlas,
          level * spritePx,
          0,
          spritePx,
          spritePx,
          offsetX + c * cell,
          offsetY + r * cell,
          cell,
          cell,
        )
      }
    }

    function stopLoop() {
      if (rafId) {
        cancelAnimationFrame(rafId)
        rafId = 0
      }
      lastTime = 0
    }

    function tick(now) {
      if (!lastTime) lastTime = now
      const dt = Math.min((now - lastTime) / 1000, 0.05)
      lastTime = now
      elapsed += dt
      renderFrame(elapsed)
      rafId = requestAnimationFrame(tick)
    }

    function syncPlayback() {
      if (motionQuery.matches || !visible || document.hidden) {
        stopLoop()
        renderFrame(motionQuery.matches ? STATIC_TIME : elapsed)
        return
      }
      if (!rafId) {
        lastTime = 0
        rafId = requestAnimationFrame(tick)
      }
    }

    configure()
    renderFrame(elapsed)

    const resizeObserver = new ResizeObserver(() => {
      configure()
      renderFrame(motionQuery.matches ? STATIC_TIME : elapsed)
    })
    resizeObserver.observe(art)

    const intersectionObserver = new IntersectionObserver(
      ([entry]) => {
        visible = entry.isIntersecting
        syncPlayback()
      },
      { threshold: 0 },
    )
    intersectionObserver.observe(section)

    motionQuery.addEventListener('change', syncPlayback)
    document.addEventListener('visibilitychange', syncPlayback)
    syncPlayback()

    return () => {
      stopLoop()
      resizeObserver.disconnect()
      intersectionObserver.disconnect()
      motionQuery.removeEventListener('change', syncPlayback)
      document.removeEventListener('visibilitychange', syncPlayback)
    }
  }, [light])

  return (
    <section ref={sectionRef} className="home-hero" aria-labelledby="home-title">
      <div className="home-hero-art" aria-hidden="true">
        <canvas ref={canvasRef} className="home-hero-canvas" />
        <HeroHalftoneField theme={theme} />
      </div>
      <div className="home-hero-caption">
        <p>Sejam bem-vindos ao</p>
        <h1 id="home-title">Agenda UnB</h1>
      </div>
      <button type="button" className="home-hero-enter" onClick={onEnter}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
          <circle cx="12" cy="7" r="4" />
        </svg>
        {label}
      </button>
      <a className="home-hero-down" href="#eventos" aria-label="Ver funcionalidades">
        <svg width="26" height="16" viewBox="0 0 28 16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M3 3.5 14 12.5 25 3.5" />
        </svg>
      </a>
    </section>
  )
}
