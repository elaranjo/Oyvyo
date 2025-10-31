import React, { forwardRef } from 'react';

export interface TextInputProps extends React.InputHTMLAttributes<HTMLInputElement> {}

const TextInput = forwardRef<HTMLInputElement, TextInputProps>(({ className = '', type = 'text', ...props }, ref) => {
  const combinedClassName = ['text-input', className].filter(Boolean).join(' ');

  return <input ref={ref} type={type} className={combinedClassName} {...props} />;
});

TextInput.displayName = 'TextInput';

export default TextInput;
