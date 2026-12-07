import { useEffect, useRef } from 'react'

// Static halftone "wave surface" that frames the hero corners.
// A gently undulating plane is projected in perspective, lit from the upper left,
// and sampled on a regular lattice. Dot size follows light and depth, then an
// organic diagonal mask keeps the field to the top-left and bottom-right edges so
// the hourglass and the "Agenda UnB" title stay the only focus.

const PALETTES = {
  dark: {
    lit: [20, 120, 255],
    deep: [1, 30, 255],
    alpha: [0.2 , 0.15],
  },
  light: {
    lit: [110, 180, 255],
    deep: [0, 95, 230],
    alpha: [0.14, 0.46],
  },
}

const ROTATION = -0.2
const LIGHT_X = -0.62
const LIGHT_Z = -0.78

function clamp01(x) {
  return x < 0 ? 0 : x > 1 ? 1 : x
}

function smoothstep(a, b, x) {
  const t = clamp01((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}

function lerp(a, b, t) {
  return a + (b - a) * t
}

// Both corners reuse the same near-camera surface: the top-left one is drawn
// rotated 180 degrees with its own wave phase, smaller reach and lighter weight,
// so it reads as an echo of the main bottom-right swell rather than a copy.
const CORNERS = {
  main: { phase: 0, weight: 1, start: [0.26, 0.2], end: [0.86, 0.78] },
  echo: { phase: 2.4, weight: 0.86, start: [0.36, 0.3], end: [0.9, 0.86] },
}

function drawField(ctx, width, height, light, corner) {
  const palette = light ? PALETTES.light : PALETTES.dark
  const from = light ? palette.lit : palette.deep
  const to = light ? palette.deep : palette.lit
  const mobile = width < 640
  const unit = Math.max(width, height)
  const { phase, weight } = corner

  // Lattice pitch on the near plane; perspective shrinks it toward the far edge.
  const pitch = Math.min(12, Math.max(7, width / 124))

  // Camera: distant horizon so perspective stays calm (far dots ~0.65 of near size).
  const horizonY = -2.4 * height
  const camH = 3.5 * height
  const focal = camH

  // Wave surface measured in plane units.
  const ampA = unit * 0.085
  const ampB = unit * 0.034
  const kxA = 4.6 / unit
  const kzA = 3.9 / unit
  const kxB = 2.1 / unit
  const kzB = 7.6 / unit
  const phA = 0.6 + phase
  const phB = 1.9 - phase * 0.7

  const height3d = (X, Z) => ampA * Math.sin(X * kxA + Z * kzA + phA)
    + ampB * Math.sin(X * kxB - Z * kzB + phB)

  const slopeX = (X, Z) => ampA * kxA * Math.cos(X * kxA + Z * kzA + phA)
    + ampB * kxB * Math.cos(X * kxB - Z * kzB + phB)

  const slopeZ = (X, Z) => ampA * kzA * Math.cos(X * kxA + Z * kzA + phA)
    - ampB * kzB * Math.cos(X * kxB - Z * kzB + phB)

  const maxSlope = ampA * Math.hypot(kxA, kzA) + ampB * Math.hypot(kxB, kzB)

  const cx = width * 0.5
  const cy = height * 0.5
  const cosR = Math.cos(ROTATION)
  const sinR = Math.sin(ROTATION)
  const halfW = width * 0.5
  const halfH = height * 0.5

  // Corner reach: portrait screens need the field pulled further in to read at all.
  const reachStart = corner.start[mobile ? 1 : 0]
  const reachEnd = corner.end[mobile ? 1 : 0]

  const zMin = -0.35 * height
  const zMax = 2.4 * height
  const xSpan = unit * 1.15
  const margin = pitch * 2

  for (let Z = zMin; Z <= zMax; Z += pitch) {
    for (let X = -xSpan; X <= xSpan; X += pitch) {
      const s = focal / (focal + Z)
      const Y = height3d(X, Z)

      // Perspective projection, then a slight tilt so the rows sweep diagonally.
      const px = X * s
      const py = horizonY + (camH - Y) * s - cy
      const sx = cx + px * cosR - py * sinR
      const sy = cy + px * sinR + py * cosR

      if (sx < -margin || sx > width + margin || sy < -margin || sy > height + margin) continue

      const nx = (sx - cx) / halfW
      const ny = (sy - cy) / halfH

      // Organic diagonal mask: the edge itself undulates so it never reads as a straight cut.
      const diag = (nx + ny) * 0.5 + 0.07 * Math.sin(nx * 3.1 - ny * 2.4 + 0.8 + phase)
      const clearCenter = smoothstep(0.5, 0.98, Math.sqrt(nx * nx * 0.85 + ny * ny * 1.15))
      const mask = smoothstep(reachStart, reachEnd, diag) * clearCenter * weight
      if (mask < 0.02) continue

      // Lambert-like shading from the slope facing the light, plus crest height.
      const facing = -(slopeX(X, Z) * LIGHT_X + slopeZ(X, Z) * LIGHT_Z) / maxSlope
      const crest = 0.5 + 0.5 * (Y / (ampA + ampB))
      const shade = clamp01(0.5 + 0.75 * facing) * 0.68 + crest * 0.32

      const radius = pitch * 0.44 * s * (0.1 + 0.9 * Math.pow(shade, 1.25)) * Math.pow(mask, 0.9)
      if (radius < 0.55) continue

      // Larger dots always carry the stronger tone: brighter on dark, deeper on light.
      const r = Math.round(lerp(from[0], to[0], shade))
      const g = Math.round(lerp(from[1], to[1], shade))
      const b = Math.round(lerp(from[2], to[2], shade))
      const alpha = lerp(palette.alpha[0], palette.alpha[1], mask * (0.45 + 0.55 * shade))

      ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`
      ctx.beginPath()
      ctx.arc(sx, sy, radius, 0, Math.PI * 2)
      ctx.fill()
    }
  }
}

export default function HeroHalftoneField({ theme }) {
  const canvasRef = useRef(null)
  const light = theme === 'light'

  useEffect(() => {
    const canvas = canvasRef.current
    const host = canvas?.parentElement
    if (!canvas || !host) return undefined

    const ctx = canvas.getContext('2d')
    if (!ctx) return undefined

    let frame = 0
    let lastW = 0
    let lastH = 0
    let lastDpr = 0

    function render() {
      frame = 0
      const rect = host.getBoundingClientRect()
      const width = Math.max(1, Math.round(rect.width))
      const height = Math.max(1, Math.round(rect.height))
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      if (width === lastW && height === lastH && dpr === lastDpr) return
      lastW = width
      lastH = height
      lastDpr = dpr

      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, width, height)
      drawField(ctx, width, height, light, CORNERS.main)
      ctx.save()
      ctx.translate(width, height)
      ctx.rotate(Math.PI)
      drawField(ctx, width, height, light, CORNERS.echo)
      ctx.restore()
    }

    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(render)
    }

    render()
    const observer = new ResizeObserver(schedule)
    observer.observe(host)

    return () => {
      if (frame) cancelAnimationFrame(frame)
      observer.disconnect()
    }
  }, [light])

  return <canvas ref={canvasRef} className="home-hero-halftone" />
}
