// Feature: a "Before you go" checklist, shared in a group trip. Cut with `checklist: false` in src/features/index.ts.
import { useContext, useEffect, useState } from 'react';
import { GroupContext } from '../talk/PlaceTalk';
import { changeId, type Todo } from '../../collab/changes';
import { Avatar } from '../../collab/GroupSheet';
import { ICheck, IPlus } from '../../ui/icons';

const KEY = 'travel-planner.todos.v1';
/** Common things to sort out before a Japan trip; one tap adds one. */
export const SUGGESTIONS = ['Suica or PASMO on your phone', 'eSIM or pocket Wi-Fi', 'Some yen in cash', 'Visit Japan Web QR codes', 'Travel insurance', 'Book timed tickets (teamLab, Ghibli)'];

const readOwn = (): Todo[] => { try { return JSON.parse(localStorage.getItem(KEY) ?? '[]') as Todo[]; } catch { return []; } };
export function clearTodos() { try { localStorage.removeItem(KEY); } catch { /* storage blocked */ } }

export function Checklist() {
  const g = useContext(GroupContext)?.group ?? null;
  const [own, setOwn] = useState<Todo[]>(readOwn);
  const [text, setText] = useState('');
  useEffect(() => { if (!g) try { localStorage.setItem(KEY, JSON.stringify(own)); } catch { /* storage blocked */ } }, [own, g]);
  const todos = g ? g.state.todos ?? [] : own;
  const me = g?.me.id ?? 'me';
  const add = (t: string) => {
    const v = t.trim().slice(0, 120);
    if (!v || todos.some((x) => x.text.toLowerCase() === v.toLowerCase())) return;
    const id = changeId();
    if (g) g.act({ kind: 'addTodo', todo: { id, text: v } }); else setOwn([...own, { id, text: v, done: false, addedBy: me }]);
    setText('');
  };
  const toggle = (x: Todo) => { if (g) g.act({ kind: 'setTodo', id: x.id, done: !x.done }); else setOwn(own.map((y) => (y.id === x.id ? { ...y, done: !y.done } : y))); };
  const remove = (x: Todo) => { if (g) g.act({ kind: 'removeTodo', id: x.id }); else setOwn(own.filter((y) => y.id !== x.id)); };
  const left = todos.filter((x) => !x.done).length;
  const unused = SUGGESTIONS.filter((s) => !todos.some((x) => x.text.toLowerCase() === s.toLowerCase()));
  const who = (id?: string) => g?.state.members.find((m) => m.id === id);

  return (
    <section className="checklist" aria-label="Before you go">
      <h2 style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>Before you go<span className="note">{todos.length ? `${left} left` : ''}</span></h2>
      {todos.length > 0 && (
        <ul className="todos">
          {todos.map((x) => { const by = who(x.doneBy); return (
            <li key={x.id} className={x.done ? 'done' : ''}>
              <button className="tick" role="checkbox" aria-checked={x.done} aria-label={x.text} onClick={() => toggle(x)}>{x.done && <ICheck />}</button>
              <span className="t">{x.text}</span>
              {x.done && by && <span className="note by-done"><Avatar m={by} size={16} />{by.id === me ? 'you' : by.name}</span>}
              <button className="xbtn" aria-label={`Remove ${x.text}`} onClick={() => remove(x)}>×</button>
            </li>
          ); })}
        </ul>
      )}
      <div className="todo-add">
        <input value={text} maxLength={120} placeholder="Add something to sort out" aria-label="New checklist item" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') add(text); }} />
        <button className="ghost" disabled={!text.trim()} onClick={() => add(text)}><IPlus />Add</button>
      </div>
      {unused.length > 0 && (
        <div className="samples" style={{ marginTop: 8 }}>
          <span className="note">Often needed in Japan:</span>
          {unused.slice(0, 4).map((s) => <button key={s} className="chip" onClick={() => add(s)}>{s}</button>)}
        </div>
      )}
      {g && <p className="note">Everyone in the group sees this list and can tick things off.</p>}
    </section>
  );
}
