import { useEffect, useId, useRef, useState } from 'react';

const normalizeSearch = text => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('pt-BR');

function resolveSelectedValues(multiple, value) {
  if (!multiple) return [];
  if (Array.isArray(value)) return value;
  return value ? [value] : [];
}

function formatTriggerLabel(multiple, selectedList, selected, placeholder) {
  if (!multiple) return selected?.label ?? placeholder;
  if (selectedList.length === 0) return placeholder;
  if (selectedList.length === 1) return selectedList[0].label;
  return `${selectedList[0].label} +${selectedList.length - 1}`;
}

function formatTriggerTitle(multiple, selectedList, selected) {
  if (!multiple) return selected?.title;
  return selectedList.length > 0 ? selectedList.map(option => option.label).join(', ') : undefined;
}

function isOptionSelected(option, multiple, selectedValues, value) {
  if (!multiple) return option.value === value;
  return option.isClear ? selectedValues.length === 0 : selectedValues.includes(option.value);
}

export default function CustomSelect({
  value, onChange, options, placeholder, dropUp = false, className = 'custom-input',
  wrapperWidth = '100%', ariaLabel, allowClear = true, disabled = false, searchLabel,
  multiple = false,
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef(null);
  const triggerRef = useRef(null);
  const searchRef = useRef(null);
  const popupId = useId();

  const selectedValues = resolveSelectedValues(multiple, value);
  const selectedList = multiple
    ? options.filter(option => selectedValues.includes(option.value))
    : [];
  const selected = multiple ? null : options.find(option => option.value === value);

  const hasSelection = multiple ? selectedList.length > 0 : Boolean(selected);
  const triggerLabel = formatTriggerLabel(multiple, selectedList, selected, placeholder);
  const triggerTitle = formatTriggerTitle(multiple, selectedList, selected);

  const term = normalizeSearch(query.trim());
  const matches = term ? options.filter(option => normalizeSearch(option.label).includes(term)) : options;
  const choices = allowClear && !term ? [{ value: '', label: placeholder, isClear: true }, ...matches] : matches;

  const close = () => {
    setIsOpen(false);
    triggerRef.current?.focus();
  };

  useEffect(() => {
    if (!isOpen) return;
    searchRef.current?.focus({ preventScroll: true });
    const closeOutside = event => {
      if (!containerRef.current?.contains(event.target)) setIsOpen(false);
    };
    const handleKey = event => {
      if (event.key === 'Escape' && containerRef.current?.contains(event.target)) {
        event.preventDefault();
        event.stopPropagation();
        close();
      }
    };
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [isOpen]);

  const select = option => {
    if (multiple) {
      if (option.isClear) {
        onChange([]);
        return;
      }
      const next = selectedValues.includes(option.value)
        ? selectedValues.filter(item => item !== option.value)
        : [...selectedValues, option.value];
      onChange(next);
      return;
    }
    close();
    onChange(option.value);
  };

  return (
    <div ref={containerRef} className="custom-select" data-open={isOpen}
      style={{ width: wrapperWidth }}
      onBlur={event => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setIsOpen(false);
      }}>
      <button ref={triggerRef} type="button"
        className={`${className} custom-select-trigger${hasSelection ? ' has-selection' : ''}`}
        disabled={disabled} aria-expanded={isOpen} aria-controls={isOpen ? popupId : undefined}
        aria-label={ariaLabel} aria-describedby={hasSelection ? `${popupId}-value` : undefined}
        onClick={() => { setQuery(''); setIsOpen(open => !open); }}>
        <span id={`${popupId}-value`} title={triggerTitle} className={hasSelection ? undefined : 'custom-select-placeholder'}>{triggerLabel}</span>
        <span aria-hidden="true" className="material-symbols-outlined custom-select-chevron">{isOpen ? 'expand_less' : 'expand_more'}</span>
      </button>
      {isOpen && !disabled && (
        <div id={popupId} className={`custom-picker-popup custom-select-popup${dropUp ? ' custom-select-up' : ''}`}>
          {searchLabel && <div className="custom-select-search">
            <input ref={searchRef} type="search" aria-label={searchLabel} placeholder={searchLabel} value={query}
              onChange={event => setQuery(event.target.value)} onKeyDown={event => {
                if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
                event.preventDefault();
                if (term && matches.length === 1) select(matches[0]);
              }} />
          </div>}
          {!choices.length && <output className="custom-select-empty">Nenhum resultado encontrado.</output>}
          {choices.map(option => {
            const isSelected = isOptionSelected(option, multiple, selectedValues, value);
            const isCheckbox = multiple && !option.isClear;
            if (isCheckbox) {
              return (
                <label key={option.value}
                  title={option.title ?? option.detail}
                  className={`custom-picker-option custom-picker-option-multi${isSelected ? ' active' : ''}`}>
                  <input type="checkbox" checked={isSelected} aria-label={option.detail}
                    onChange={() => select(option)} />
                  <span className="custom-select-option-label">{option.label}</span>
                </label>
              );
            }
            return (
              <button key={option.isClear ? '__clear__' : option.value} type="button"
                aria-pressed={isSelected}
                aria-label={option.detail} title={option.title ?? option.detail}
                className={`custom-picker-option${option.isClear && multiple ? ' custom-picker-option-clear' : ''}${isSelected ? ' active' : ''}`}
                onClick={() => select(option)}>
                <span className="custom-select-option-label">{option.label}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
