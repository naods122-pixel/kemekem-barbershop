// Stage A frontend Rev3.4 / Rev3.4.1: one administrator settings field (an <input> or a <textarea>).
//
// The field shows the stored value until the administrator types in it. Typing makes the field "edited".
//   * A stored value that changes while the field is NOT edited (a background refresh, another session's change, the
//     settings finishing loading) is shown at once. Nothing is written.
//   * A stored value that changes while the field IS edited does not replace what the administrator typed.
//   * Leaving the field writes only when it was edited AND its text differs from the stored value — or, while an
//     earlier save of this field is still on its way (Rev3.4.1), from the text that save is storing. So quickly
//     changing a field back to its old value is saved too, and the saves are queued in order by the caller.
//   * onCommit(text) returns true (saved, or nothing needed saving), 'revert' (the entry was refused: show the stored
//     value again) or false (the write failed: keep the administrator's text so they can try again).
//   * When a save finishes, the field stops being "edited" only if its text is still the text that was saved; text
//     typed since then is kept.
// Every attribute the caller passes (id, type, className, rows, min, step, maxLength, ...) reaches the element unchanged.
import React, { useEffect, useRef, useState } from 'react';

export default function SettingField({ as = 'input', value, onCommit, disabled = false, ...rest }) {
  const stored = value === null || value === undefined ? '' : String(value);
  const [draft, setDraft] = useState(stored);
  const [edited, setEdited] = useState(false);
  const draftNow = useRef(stored);      // the text in the field right now (state updates are not immediate)
  const pending = useRef(0);            // saves of this field still on their way
  const lastSent = useRef(null);        // the text the most recent of them is storing

  useEffect(() => {
    if (!edited) { setDraft(stored); draftNow.current = stored; }
  }, [stored, edited]);

  const handleBlur = async (e) => {
    if (!edited || disabled) return;
    const text = e.target.value;
    const base = pending.current > 0 ? lastSent.current : stored;
    if (text === base) { if (pending.current === 0) setEdited(false); return; }
    pending.current += 1; lastSent.current = text;
    let outcome = false;
    try { outcome = await onCommit(text); } finally { pending.current -= 1; }
    if (draftNow.current !== text) return;          // typed again while saving: keep the newer text as edited
    if (outcome === false) return;                  // not saved: keep the text so leaving the field again retries
    setEdited(false);                               // saved, or refused ('revert'): the field shows the stored value
  };

  // createElement rather than JSX so that the element type can be either 'input' or 'textarea'.
  return React.createElement(as, {
    ...rest,
    disabled,
    value: draft,
    onChange: (e) => { draftNow.current = e.target.value; setDraft(e.target.value); setEdited(true); },
    onBlur: handleBlur,
  });
}
