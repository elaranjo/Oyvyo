import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from './i18n';

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectInputProps {
  options: SelectOption[];
  value?: string;
  placeholder?: string;
  onChange?: (value: string) => void;
  className?: string;
}

const SelectInput: React.FC<SelectInputProps> = ({
  options,
  value = '',
  placeholder = 'Select…',
  onChange,
  className = '',
}) => {
  const { t } = useTranslation();
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [dropdownStyles, setDropdownStyles] = useState<React.CSSProperties>({});
  const portalTarget = typeof document !== 'undefined' ? document.body : null;
  const effectivePlaceholder = placeholder ?? t('select.placeholder');

  const selectedOption = useMemo(
    () => options.find((option) => option.value === value),
    [options, value],
  );

  const handleToggle = () => {
    setIsOpen((prev) => !prev);
  };

  const handleOptionSelect = (optionValue: string) => {
    if (onChange) {
      onChange(optionValue);
    }
    setIsOpen(false);
  };

  const updateDropdownPosition = () => {
    if (!buttonRef.current) return;

    const rect = buttonRef.current.getBoundingClientRect();
    const spacing = 8;
    const viewportHeight = window.innerHeight;
    const listHeight = listRef.current?.offsetHeight ?? 0;

    let top = rect.bottom + spacing;
    if (top + listHeight > viewportHeight - spacing) {
      top = Math.max(spacing, rect.top - spacing - listHeight);
    }

    setDropdownStyles({
      top,
      left: rect.left,
      width: rect.width,
    });
  };

  useLayoutEffect(() => {
    if (!isOpen) return;

    updateDropdownPosition();
    const handleResize = () => updateDropdownPosition();

    window.addEventListener('resize', handleResize);
    window.addEventListener('scroll', handleResize, true);

    const raf = requestAnimationFrame(() => updateDropdownPosition());

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('scroll', handleResize, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, options.length]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node) &&
        (!listRef.current || !listRef.current.contains(event.target as Node))
      ) {
        setIsOpen(false);
      }
    };

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    } else {
      document.removeEventListener('mousedown', handleClickOutside);
    }

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOpen]);

  return (
    <div
      ref={containerRef}
      className={`select-input ${isOpen ? 'select-input--open' : ''} ${className}`}
    >
      <button
        type="button"
        className="select-input__button"
        onClick={handleToggle}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        ref={buttonRef}
      >
        <span className={`select-input__value ${selectedOption ? '' : 'select-input__value--placeholder'}`}>
          {selectedOption ? selectedOption.label : effectivePlaceholder}
        </span>
        <span className="select-input__icon" aria-hidden="true" />
      </button>
      {isOpen && portalTarget &&
        createPortal(
          <ul
            ref={listRef}
            className="select-input__list"
            role="listbox"
            style={dropdownStyles}
          >
            {options.map((option) => {
              const isSelected = option.value === value;
              return (
                <li
                  key={option.value}
                  role="option"
                  aria-selected={isSelected}
                  className={`select-input__option ${
                    isSelected ? 'select-input__option--selected' : ''
                  }`}
                  onMouseDown={(event) => {
                    event.preventDefault();
                    handleOptionSelect(option.value);
                  }}
                >
                  {option.label}
                </li>
              );
            })}
          </ul>,
          portalTarget
        )}
    </div>
  );
};

export default SelectInput;
