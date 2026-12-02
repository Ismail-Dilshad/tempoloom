// The pieces every state of the details panel is made of, in CuteCut's design (ui/cc/props.css): the panel
// with its Fredoka title, a section (a soft tile with a title and an optional reset), a slider's track filled
// from where it rests, and a number box that empties when clicked and saves on Enter or when it loses focus.
import {type ReactNode} from 'react';
import {Icon} from '@/ui/Icon';
import {SoftNumber} from '@/ui/SoftNumber';

/** The details panel: its title (with the head's own buttons beside it), or for a clip its tabs in the
 *  title's place; then the body. */
export function Panel({title, tools, tabs, children}: {title?: string; tools?: ReactNode; tabs?: ReactNode; children: ReactNode}) {
  return (
    <section className="ed-panel ed-props cc cc-props" aria-label="Details and clip properties">
      {tabs ?? (
        <header className="cc-props-head">
          <h2 className="cc-title" dir="auto" data-tooltip={title}>
            {title}
          </h2>
          {tools}
        </header>
      )}
      {children}
    </section>
  );
}

/** A section: a soft tile with a title and, when it has one, a reset. */
export function Section({title, onReset, children, ...attrs}: {title?: string; onReset?: () => void; children: ReactNode} & Record<`data-${string}`, string>) {
  return (
    <section className="cc-sec" {...attrs}>
      {title && (
        <header>
          <h3>{title}</h3>
          {onReset && (
            <button type="button" className="cc-btn icon sm ghost" aria-label={`Reset ${title}`} data-tooltip={`Reset ${title}`} onClick={onReset}>
              <Icon name="rotate-ccw" />
            </button>
          )}
        </header>
      )}
      {children}
    </section>
  );
}

/** A slider's fill: from where it rests (0, or the middle of a two-way slider) to the value. */
export {fill} from '@/ui/range';

/** A row's number: empties when clicked to type a new one, saved on Enter or when left (ui/SoftNumber). */
export function NumberBox({id, label, value, min, max, step, onCommit}: {id: string; label?: string; value: number; min: number; max: number; step: number; onCommit: (v: number) => void}) {
  return <SoftNumber id={id} label={label} value={value} min={min} max={max} step={step} onCommit={onCommit} />;
}

/** Tabs walked with the arrow keys, Home and End (the chosen one is the only stop for Tab). */
export function tabKeys(ids: readonly string[], current: string, choose: (id: string) => void) {
  return (e: React.KeyboardEvent<HTMLElement>) => {
    const i = ids.indexOf(current);
    const next = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? ids.length - 1 : null;
    if (next === null) return;
    e.preventDefault();
    const id = ids[(next + ids.length) % ids.length]!;
    choose(id);
    e.currentTarget.querySelector<HTMLElement>(`[data-ptab="${id}"]`)?.focus();
  };
}
