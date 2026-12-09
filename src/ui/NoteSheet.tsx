// A day's note on a touch screen: a sheet that sits above the keyboard, with the text box and Save in view.
// Closing it any way keeps what was typed, as the inline box does when it loses focus; an empty note removes it.
import { useRef } from 'react';
import { DAY_NOTE_MAX } from '../plan/trip';
import { Sheet } from './Sheet';

export function NoteSheet({ title, note, open, onSave }: { title: string; note: string; open: boolean; onSave: (v: string) => void }) {
  const box = useRef<HTMLTextAreaElement>(null);
  const save = () => onSave(box.current?.value ?? note);
  return (
    <Sheet title={title} open={open} onClose={save}
      foot={<button type="button" className="btn note-save" onClick={save}>{note ? 'Save' : 'Add note'}</button>}>
      <div className="pad note-pad">
        <textarea ref={box} className="note-sheet-input" autoFocus defaultValue={note} maxLength={DAY_NOTE_MAX} rows={5}
          aria-label={title} placeholder="Tickets to collect, cash for the onsen, meet in the hotel lobby at 8" />
        {note && <p className="note">Clear the text and save to remove the note.</p>}
      </div>
    </Sheet>
  );
}
