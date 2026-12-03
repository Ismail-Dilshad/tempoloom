import type {ComponentPropsWithoutRef} from 'react';
import {Icon} from './Icon';

type Props = Omit<ComponentPropsWithoutRef<'input'>, 'type' | 'aria-label'> & {label: string};

export function SearchField({label, placeholder = label, className = '', ...input}: Props) {
  return (
    <label className={`cc-field cc-input-surface ${className}`}>
      <Icon name="search" />
      <input {...input} type="search" dir="auto" aria-label={label} placeholder={placeholder} />
    </label>
  );
}
