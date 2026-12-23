import { createEffect, createSignal, onSettled, Show, untrack } from "solid-js";
import type { JSX } from "@solidjs/web";
import type { Picture } from "../src/editor-stage.tsx";
import { Icon, type IconName } from "./icon.tsx";
import type { Session } from "./session.ts";

/** Minutes, seconds and frames. */
export function clock(frame: number, fps: number) {
  const whole = Math.round(fps);
  const seconds = Math.floor(frame / whole);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${Math.floor(seconds / 60)}:${pad(seconds % 60)}.${pad(Math.floor(frame % whole))}`;
}
export const seconds = (frames: number, fps: number) => `${(frames / fps).toFixed(2)} s`;

/** A button with only an icon. Its name shows on hover, with its key. */
export function IconButton(props: {
  icon: IconName;
  label: string;
  keys?: string;
  pressed?: boolean;
  disabled?: boolean;
  class?: string;
  onClick: (event: MouseEvent & { currentTarget: HTMLButtonElement }) => void;
}) {
  return (
    <button
      type="button"
      class={["icon", props.class]}
      aria-label={props.label}
      aria-pressed={props.pressed === undefined ? undefined : props.pressed ? "true" : "false"}
      data-tip={props.label}
      data-keys={props.keys}
      disabled={props.disabled}
      onClick={(event) => props.onClick(event)}
    >
      <Icon name={props.icon} />
    </button>
  );
}

/** One tooltip for the page. It waits before the first, then moves between neighbors at once. */
export function Tips() {
  const [tip, setTip] = createSignal<{ text: string; keys?: string; x: number; y: number }>();
  const [shown, setShown] = createSignal(false);
  let bubble!: HTMLDivElement;
  onSettled(() => {
    let timer: ReturnType<typeof setTimeout>;
    let last = 0;
    let target: Element | null = null;
    const hide = () => {
      clearTimeout(timer);
      if (untrack(shown)) last = performance.now();
      target = null;
      setShown(false);
    };
    const over = (event: Event) => {
      const next = (event.target as Element).closest?.("[data-tip]") ?? null;
      if (next === target) return;
      hide();
      if (!next || (event.type === "focusin" && !next.matches(":focus-visible"))) return;
      if (event instanceof PointerEvent && event.pointerType === "touch") return;
      target = next;
      timer = setTimeout(
        () => {
          const { left, width, top, bottom } = next.getBoundingClientRect();
          const { tip: text = "", keys } = (next as HTMLElement).dataset;
          const above = bottom + 40 > innerHeight;
          setTip({ text, keys, x: left + width / 2, y: above ? top - 36 : bottom + 8 });
          setShown(true);
        },
        performance.now() - last < 300 ? 0 : 450,
      );
    };
    const stop = new AbortController();
    for (const type of ["pointerover", "focusin"]) document.addEventListener(type, over, stop);
    for (const type of ["pointerdown", "keydown", "scroll"])
      document.addEventListener(type, hide, { capture: true, signal: stop.signal });
    return () => (stop.abort(), clearTimeout(timer));
  });
  // Keep the bubble inside the window, whatever its width.
  createEffect(tip, (tip) => {
    if (!tip) return;
    const half = bubble.offsetWidth / 2;
    const x = Math.max(half + 8, Math.min(innerWidth - half - 8, tip.x));
    bubble.style.left = `${x - half}px`;
    bubble.style.top = `${tip.y}px`;
  });
  return (
    <div class={["tip", { shown: shown() }]} ref={bubble} aria-hidden="true">
      <span>{tip()?.text}</span>
      <Show when={tip()?.keys}>{(keys) => <kbd>{keys()}</kbd>}</Show>
    </div>
  );
}

/** A panel that opens next to its button, and closes on Escape or a click elsewhere. */
export function Popup(props: {
  label: string;
  class?: string;
  trigger: (open: (event: { currentTarget: Element }) => void, isOpen: () => boolean) => JSX.Element;
  children: () => JSX.Element;
}) {
  const [open, setOpen] = createSignal(false);
  let panel!: HTMLDivElement;
  function show(event: { currentTarget: Element }) {
    const anchor = event.currentTarget;
    setOpen(true);
    // Measure once its content is there.
    requestAnimationFrame(() => {
      panel.showPopover();
      const at = anchor.getBoundingClientRect();
      const { offsetWidth: width, offsetHeight: height } = panel;
      const below = at.bottom + 8 + height <= innerHeight - 8;
      const left = Math.max(8, Math.min(innerWidth - width - 8, at.right - width));
      const top = below ? at.bottom + 8 : Math.max(8, at.top - height - 8);
      Object.assign(panel.style, {
        left: `${left}px`,
        top: `${top}px`,
        transformOrigin: `${at.left + at.width / 2 - left}px ${below ? "0" : "100%"}`,
      });
      panel.querySelector<HTMLElement>("input, button")?.focus({ preventScroll: true });
    });
  }
  return (
    <>
      {props.trigger(show, open)}
      <div
        popover="auto"
        role="dialog"
        aria-label={props.label}
        class={["popup", props.class]}
        ref={panel}
        onToggle={(event) => (event as unknown as ToggleEvent).newState === "closed" && setOpen(false)}
      >
        <Show when={open()}>{props.children()}</Show>
      </div>
    </>
  );
}

/** A row of choices with one thumb that slides to the chosen one. */
export function Segments<T extends string | number>(props: {
  label: string;
  value: T;
  options: readonly { value: T; label: string; icon?: IconName }[];
  onChange: (value: T) => void;
}) {
  const index = () => props.options.findIndex(({ value }) => value === props.value);
  return (
    <div
      class="segments"
      role="radiogroup"
      aria-label={props.label}
      style={{ "--count": props.options.length, "--index": index() }}
      onKeyDown={(event) => {
        const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
        const next = by && props.options[index() + by];
        if (!next) return;
        event.preventDefault();
        event.stopPropagation();
        props.onChange(next.value);
        event.currentTarget.querySelectorAll("button")[index()]?.focus();
      }}
    >
      {props.options.map((option) => (
        <button
          type="button"
          role="radio"
          aria-checked={props.value === option.value ? "true" : "false"}
          aria-label={option.icon ? option.label : undefined}
          data-tip={option.icon ? option.label : undefined}
          tabindex={props.value === option.value ? 0 : -1}
          onClick={() => props.onChange(option.value)}
        >
          {option.icon ? <Icon name={option.icon} /> : option.label}
        </button>
      ))}
    </div>
  );
}

/** Live frames of the video, drawn by the video's own page. */
export function Pictures(props: {
  session: Session;
  name: string;
  list: () => Picture[];
  style?: JSX.CSSProperties;
}) {
  const { session, name } = props;
  onSettled(() => {
    const stop = session.onPictures(
      (ready) => ready === name && session.draw(name, untrack(props.list)),
    );
    return () => {
      stop();
      session.closePictures(name);
    };
  });
  createEffect(props.list, (list) => session.draw(name, list));
  return (
    <iframe
      class="pictures"
      name={name}
      title="Pictures of the video"
      aria-hidden="true"
      src="/"
      tabindex="-1"
      style={props.style}
    />
  );
}
