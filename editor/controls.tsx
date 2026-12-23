import { createEffect, createSignal, For, Show, untrack } from "solid-js";
import { IconButton, Popup } from "./parts.tsx";

/** A slider with its value beside it. The value can be typed too. */
export function Slider(props: {
  id: string;
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  /** Turns the value into the text to show, and back. */
  unit?: { show: (value: number) => string; read: (text: string) => number };
  onChange: (value: number) => void;
}) {
  const filled = () => (props.value - props.min) / Math.max(props.max - props.min, 1e-9);
  const shown = () => props.unit?.show(props.value) ?? String(+props.value.toFixed(3));
  const set = (value: number) => {
    if (!Number.isFinite(value)) return;
    const { min, max, step } = props;
    const stepped = min + Math.round((value - min) / step) * step;
    props.onChange(+Math.max(min, Math.min(max, stepped)).toFixed(6));
  };
  return (
    <div class="slider">
      <input
        id={props.id}
        type="range"
        min={props.min}
        max={props.max}
        step={props.step}
        value={props.value}
        aria-valuetext={shown()}
        style={{ "--filled": filled() }}
        onInput={(event) => props.onChange(event.currentTarget.valueAsNumber)}
      />
      <input
        class="value"
        type="text"
        inputmode="decimal"
        aria-label={`${props.label} value`}
        value={shown()}
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => {
          set(props.unit?.read(event.currentTarget.value) ?? parseFloat(event.currentTarget.value));
          event.currentTarget.value = shown();
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") return event.currentTarget.blur();
          const by = { ArrowUp: 1, ArrowDown: -1 }[event.key];
          if (!by) return;
          event.preventDefault();
          set(props.value + by * props.step * (event.shiftKey ? 10 : 1));
        }}
      />
    </div>
  );
}

type Hsv = { h: number; s: number; v: number };
function toHsv(hex: string): Hsv {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255) as [
    number,
    number,
    number,
  ];
  const v = Math.max(r, g, b);
  const c = v - Math.min(r, g, b);
  const h = !c ? 0 : v === r ? (g - b) / c : v === g ? 2 + (b - r) / c : 4 + (r - g) / c;
  return { h: (h * 60 + 360) % 360, s: v && c / v, v };
}
function toHex({ h, s, v }: Hsv) {
  const channel = (n: number) => {
    const k = (n + h / 60) % 6;
    const value = v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
    return Math.round(value * 255)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${channel(5)}${channel(3)}${channel(1)}`;
}
type Dropper = { open(): Promise<{ sRGBHex: string }> };
const EyeDropper = (window as Window & { EyeDropper?: new () => Dropper }).EyeDropper;

export function ColorField(props: {
  id: string;
  label: string;
  value: string;
  /** Colors already in the video, to stay consistent. */
  palette: readonly string[];
  onChange: (value: string) => void;
}) {
  return (
    <div class="color">
      <Popup
        label={props.label}
        class="picker"
        trigger={(open, isOpen) => (
          <button
            type="button"
            class="swatch"
            aria-label={`Pick ${props.label.toLowerCase()}`}
            aria-expanded={isOpen() ? "true" : "false"}
            style={{ "--color": props.value }}
            onClick={open}
          />
        )}
      >
        {() => <Picker value={props.value} palette={props.palette} onChange={props.onChange} />}
      </Popup>
      <Hex id={props.id} value={props.value} onChange={props.onChange} />
    </div>
  );
}

function Hex(props: { id?: string; value: string; onChange: (value: string) => void }) {
  return (
    <input
      id={props.id}
      aria-label={props.id ? undefined : "Hex color"}
      class="hex"
      type="text"
      spellcheck={false}
      value={props.value}
      onFocus={(event) => event.currentTarget.select()}
      onInput={(event) => {
        const text = event.currentTarget.value.trim().replace(/^#?/, "#");
        if (/^#[\da-f]{6}$/i.test(text)) props.onChange(text.toLowerCase());
      }}
      onBlur={(event) => (event.currentTarget.value = props.value)}
    />
  );
}

function Picker(props: {
  value: string;
  palette: readonly string[];
  onChange: (value: string) => void;
}) {
  // Grey has no hue and black no saturation, so remember where the handles were.
  const [at, setAt] = createSignal<Hsv>(untrack(() => toHsv(props.value)));
  createEffect(
    () => props.value,
    (value) => {
      if (value !== toHex(untrack(at))) setAt(toHsv(value));
    },
  );
  const move = (next: Partial<Hsv>) => {
    const color = { ...untrack(at), ...next };
    setAt(color);
    props.onChange(toHex(color));
  };
  const clamp = (value: number) => Math.max(0, Math.min(1, value));
  function field(event: PointerEvent & { currentTarget: HTMLElement }) {
    if (event.type === "pointerdown") event.currentTarget.setPointerCapture(event.pointerId);
    else if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const { left, top, width, height } = event.currentTarget.getBoundingClientRect();
    move({ s: clamp((event.clientX - left) / width), v: 1 - clamp((event.clientY - top) / height) });
  }
  return (
    <>
      <div
        class="shade"
        role="slider"
        tabindex="0"
        aria-label="Saturation and brightness"
        aria-valuenow={Math.round(at().s * 100)}
        aria-valuetext={`Saturation ${Math.round(at().s * 100)}%, brightness ${Math.round(at().v * 100)}%`}
        style={{ "--hue": toHex({ h: at().h, s: 1, v: 1 }) }}
        onPointerDown={field}
        onPointerMove={field}
        onKeyDown={(event) => {
          const by = event.shiftKey ? 0.1 : 0.01;
          const { s, v } = at();
          if (event.key === "ArrowLeft") move({ s: clamp(s - by) });
          else if (event.key === "ArrowRight") move({ s: clamp(s + by) });
          else if (event.key === "ArrowUp") move({ v: clamp(v + by) });
          else if (event.key === "ArrowDown") move({ v: clamp(v - by) });
          else return;
          event.preventDefault();
        }}
      >
        <i
          style={{
            left: `${at().s * 100}%`,
            top: `${(1 - at().v) * 100}%`,
            background: props.value,
          }}
        />
      </div>
      <input
        class="hue"
        type="range"
        aria-label="Hue"
        min="0"
        max="359"
        value={Math.round(at().h)}
        onInput={(event) => move({ h: event.currentTarget.valueAsNumber })}
      />
      <div class="exact">
        <Hex value={props.value} onChange={props.onChange} />
        <Show when={EyeDropper}>
          {(EyeDropper) => (
            <IconButton
              icon="dropper"
              label="Pick from the screen"
              onClick={() =>
                new (EyeDropper())().open().then(
                  ({ sRGBHex }) => props.onChange(sRGBHex.toLowerCase()),
                  () => {},
                )
              }
            />
          )}
        </Show>
      </div>
      <p class="caption">In this video</p>
      <div class="palette">
        <For each={props.palette}>
          {(color) => (
            <button
              type="button"
              class="swatch"
              aria-label={color}
              aria-pressed={color === props.value ? "true" : "false"}
              style={{ "--color": color }}
              onClick={() => props.onChange(color)}
            />
          )}
        </For>
      </div>
    </>
  );
}
