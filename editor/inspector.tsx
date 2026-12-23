import { createSignal, For, Match, onCleanup, Show, Switch } from "solid-js";
import type { JSX } from "@solidjs/web";
import type { SceneInfo, SettingInfo } from "../src/editable.ts";
import { transitionOf } from "../src/transitions.ts";
import { ColorField, Slider } from "./controls.tsx";
import { clock, Segments } from "./parts.tsx";
import { limits, type Session } from "./session.ts";

const groups = [
  { title: "Content", kinds: ["text", "choice"] },
  { title: "Look", kinds: ["number", "switch"] },
  { title: "Colors", kinds: ["color"] },
];

/** The selected scene: its timing, how it enters, and the settings it declares. */
export function Inspector(props: { session: Session; editable: boolean }) {
  const { session } = props;
  const scene = () => session.scenes()[session.selected()];
  const fps = () => session.config()?.fps ?? 30;
  const range = () => limits(session.scenes(), session.selected());
  const unit = {
    show: (frames: number) => `${(frames / fps()).toFixed(2)} s`,
    read: (text: string) => parseFloat(text) * fps(),
  };
  const palette = () => [
    ...new Set(
      session
        .scenes()
        .flatMap((scene) => scene.settings.filter(({ kind }) => kind === "color"))
        .map(({ value }) => String(value)),
    ),
  ];
  return (
    <aside class="panel" aria-label="Scene settings">
      <Show
        when={scene()}
        fallback={
          <Show when={session.config()}>
            <p class="note">
              This video has no scenes on the timeline. Pass scenes to defineVideo() to see them
              here.
            </p>
          </Show>
        }
      >
        {(scene) => (
          <>
            <div class="title">
              <h2>{scene().name}</h2>
              <Show when={changed(scene())}>
                <button type="button" class="text" onClick={() => session.resetScene(scene())}>
                  Reset scene
                </button>
              </Show>
              <p class="quiet">
                {`${clock(scene().start, fps())} to ${clock(scene().start + scene().durationInFrames, fps())}`}
              </p>
            </div>
            <Show
              when={scene().key !== undefined && props.editable}
              fallback={
                <p class="note">
                  {props.editable
                    ? "Declare this scene with editable() to change it here."
                    : "Add an edits.json file next to index.html to change scenes here."}
                </p>
              }
            >
              <section class="group">
                <h3>Timing</h3>
                <Field
                  label="Length"
                  changed={scene().durationInFrames !== scene().initialDuration}
                  reset={() =>
                    session.setTiming(
                      scene(),
                      "durationInFrames",
                      Math.max(range().shortest, scene().initialDuration),
                    )
                  }
                >
                  {(id) => (
                    <Slider
                      id={id}
                      label="Length"
                      min={range().shortest}
                      max={Math.max(scene().initialDuration * 3, scene().durationInFrames)}
                      step={1}
                      value={scene().durationInFrames}
                      unit={unit}
                      onChange={(value) => session.setTiming(scene(), "durationInFrames", value)}
                    />
                  )}
                </Field>
              </section>
              <Show when={session.selected() > 0}>
                <Entrance session={session} scene={scene()} unit={unit} />
              </Show>
              <For each={groups}>
                {(group) => {
                  const settings = () =>
                    scene().settings.filter(({ kind }) => group.kinds.includes(kind));
                  return (
                    <Show when={settings().length > 0}>
                      <section class="group">
                        <h3>{group.title}</h3>
                        <For each={settings()} keyed={(setting) => `${scene().key}.${setting.key}`}>
                          {(setting) => (
                            <Field
                              label={setting().label}
                              inline={setting().kind === "color" || setting().kind === "switch"}
                              changed={setting().value !== setting().initial}
                              reset={() =>
                                session.setSetting(
                                  scene(),
                                  setting().key,
                                  setting().initial,
                                  setting().initial,
                                )
                              }
                            >
                              {(id) => (
                                <Control
                                  id={id}
                                  setting={setting()}
                                  palette={palette()}
                                  onChange={(value) =>
                                    session.setSetting(
                                      scene(),
                                      setting().key,
                                      value,
                                      setting().initial,
                                    )
                                  }
                                />
                              )}
                            </Field>
                          )}
                        </For>
                      </section>
                    </Show>
                  );
                }}
              </For>
            </Show>
          </>
        )}
      </Show>
    </aside>
  );
}

const changed = (scene: SceneInfo) =>
  scene.key !== undefined &&
  (scene.durationInFrames !== scene.initialDuration ||
    scene.transition.type !== scene.initialTransition.type ||
    scene.transition.from !== scene.initialTransition.from ||
    (scene.overlap > 0 && scene.overlap !== scene.initialOverlap) ||
    scene.settings.some(({ value, initial }) => value !== initial));

const transitions = [
  { type: "none", name: "Cut" },
  { type: "fade", name: "Fade" },
  { type: "slide", name: "Slide" },
  { type: "push", name: "Push" },
  { type: "wipe", name: "Wipe" },
  { type: "zoom", name: "Zoom" },
];
const sides = [
  { value: "left", label: "From the left", icon: "right" },
  { value: "right", label: "From the right", icon: "left" },
  { value: "top", label: "From the top", icon: "down" },
  { value: "bottom", label: "From the bottom", icon: "up" },
] as const;

/** How the scene takes over from the one before it. */
function Entrance(props: {
  session: Session;
  scene: SceneInfo;
  unit: { show: (value: number) => string; read: (text: string) => number };
}) {
  const { session } = props;
  const scene = () => props.scene;
  const chosen = () => scene().transition;
  const longest = () => limits(session.scenes(), session.selected()).longestOverlap;
  return (
    <section class="group">
      <h3>Transition</h3>
      <div class="transitions" role="radiogroup" aria-label="Transition">
        <For each={transitions}>
          {(option) => (
            <button
              type="button"
              role="radio"
              aria-checked={chosen().type === option.type ? "true" : "false"}
              onClick={() => {
                const from = scene().initialTransition;
                session.setTransition(
                  scene(),
                  option.type === from.type ? from : { type: option.type },
                );
              }}
            >
              <Preview type={option.type} from={chosen().from} />
              {option.name}
            </button>
          )}
        </For>
      </div>
      <Show when={chosen().type !== "none"}>
        <Show when={chosen().from}>
          {(from) => (
            <div class="field inline">
              <span class="label">Direction</span>
              <Segments
                label="Direction"
                value={from()}
                options={sides}
                onChange={(from) =>
                  session.setTransition(scene(), { type: chosen().type, from })
                }
              />
            </div>
          )}
        </Show>
        <Field
          label="Duration"
          changed={
            scene().initialOverlap > 0 &&
            scene().overlap !== Math.min(longest(), scene().initialOverlap)
          }
          reset={() =>
            session.setTiming(scene(), "overlap", Math.min(longest(), scene().initialOverlap))
          }
        >
          {(id) => (
            <Slider
              id={id}
              label="Duration"
              min={1}
              max={longest()}
              step={1}
              value={scene().overlap}
              unit={props.unit}
              onChange={(value) => session.setTiming(scene(), "overlap", value)}
            />
          )}
        </Field>
      </Show>
    </section>
  );
}

/** The transition itself on two plain cards. It plays while the pointer is over it. */
function Preview(props: { type: string; from?: string }) {
  const rest = 0.45;
  const [progress, setProgress] = createSignal(rest);
  const transition = () => transitionOf({ type: props.type, from: props.from });
  let id = 0;
  function play() {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    cancelAnimationFrame(id);
    const start = performance.now();
    const tick = (now: number) => {
      const at = ((now - start) % 1100) / 700;
      setProgress(Math.min(1, Math.max(0, at)));
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
  }
  const stop = () => (cancelAnimationFrame(id), setProgress(rest));
  onCleanup(() => cancelAnimationFrame(id));
  return (
    <span class="preview" aria-hidden="true" onPointerEnter={play} onPointerLeave={stop}>
      <i style={transition()?.exit?.(progress())}>A</i>
      <i
        style={
          transition()
            ? transition()!.enter?.(progress())
            : { "clip-path": progress() < 0.5 && progress() !== rest ? "inset(100%)" : "inset(0 0 0 50%)" }
        }
      >
        B
      </i>
    </span>
  );
}

let fields = 0;
function Field(props: {
  label: string;
  changed: boolean;
  reset: () => void;
  inline?: boolean;
  children: (id: string) => JSX.Element;
}) {
  const id = `field-${++fields}`;
  return (
    <div class={["field", { inline: props.inline }]}>
      <span class="label">
        <label for={id}>{props.label}</label>
        <button
          type="button"
          class="reset"
          aria-label={`Reset ${props.label.toLowerCase()}`}
          data-tip="Changed from the code. Click to reset."
          hidden={!props.changed}
          onClick={props.reset}
        />
      </span>
      {props.children(id)}
    </div>
  );
}

function Control(props: {
  id: string;
  setting: SettingInfo;
  palette: readonly string[];
  onChange: (value: string | number | boolean) => void;
}) {
  const kind = () => props.setting.kind;
  const text = () => String(props.setting.value);
  const limited = () => props.setting.min !== undefined && props.setting.max !== undefined;
  return (
    <Switch>
      <Match when={kind() === "number" && limited()}>
        <Slider
          id={props.id}
          label={props.setting.label}
          min={props.setting.min!}
          max={props.setting.max!}
          step={props.setting.step ?? 1}
          value={props.setting.value as number}
          onChange={props.onChange}
        />
      </Match>
      <Match when={kind() === "number"}>
        <input
          id={props.id}
          type="number"
          step={props.setting.step ?? "any"}
          min={props.setting.min}
          max={props.setting.max}
          value={text()}
          onInput={(event) => {
            const value = event.currentTarget.valueAsNumber;
            if (Number.isFinite(value) && event.currentTarget.validity.valid) props.onChange(value);
          }}
        />
      </Match>
      <Match when={kind() === "color"}>
        <ColorField
          id={props.id}
          label={props.setting.label}
          value={text()}
          palette={props.palette}
          onChange={props.onChange}
        />
      </Match>
      <Match when={kind() === "switch"}>
        <input
          id={props.id}
          type="checkbox"
          role="switch"
          checked={props.setting.value as boolean}
          onChange={(event) => props.onChange(event.currentTarget.checked)}
        />
      </Match>
      <Match when={kind() === "choice" && props.setting.options!.length <= 3}>
        <Segments
          label={props.setting.label}
          value={text()}
          options={props.setting.options!.map((value) => ({ value, label: value }))}
          onChange={props.onChange}
        />
      </Match>
      <Match when={kind() === "choice"}>
        <select
          id={props.id}
          value={text()}
          onChange={(event) => props.onChange(event.currentTarget.value)}
        >
          <For each={props.setting.options}>{(option) => <option>{option}</option>}</For>
        </select>
      </Match>
      <Match when={kind() === "text"}>
        <textarea
          id={props.id}
          rows="1"
          value={text()}
          onInput={(event) => props.onChange(event.currentTarget.value)}
        />
      </Match>
    </Switch>
  );
}
