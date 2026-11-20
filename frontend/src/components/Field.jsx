export default function Field({ id, label, error, hint, children }) {
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined;
  return (
    <div className={`field${error ? ' field--error' : ''}`}>
      <label htmlFor={id}>{label}</label>
      {children({ id, 'aria-invalid': Boolean(error), 'aria-describedby': describedBy })}
      {hint && <div id={`${id}-hint`} className="field__hint">{hint}</div>}
      {error && <div id={`${id}-error`} className="field__error" role="alert">{error}</div>}
    </div>
  );
}
