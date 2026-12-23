import { For, Match, Show, Switch } from "solid-js";
import type { JSX } from "@solidjs/web";
import type { SettingInfo } from "../src/editable.ts";
import { limits, type Session } from "./session.ts";

const number = (value: number) => String(+value.toFixed(3));

/** The selected scene: its length, its transition and the settings it declares. */
export function Inspector(props: { session: Session; editable: boolean }) {
  const { session } = props;
  const scene = () => session.scenes()[session.selected()];
  const fps = () => session.config()?.fps ?? 30;
  const range = () => limits(session.scenes(), session.selected());
  const seconds = (frames: number) => `${(frames / fps()).toFixed(2)} s`;
  return (
    <aside aria-label="Scene settings">
      <Show
        when={scene()}
        fallback={
          <Show when={session.config()}>
            <p class="quiet">
              This video has no scenes on the timeline. Pass scenes to defineVideo() to see them
              here.
            </p>
          </Show>
        }
      >
        {(scene) => (
          <>
            <h2>{scene().name}</h2>
            <Show
              when={scene().key !== undefined && props.editable}
              fallback={
                <p class="quiet">
                  {props.editable
                    ? "Declare this scene with editable() to change it here."
                    : "Add an edits.json file next to index.html to change scenes here."}
                </p>
              }
            >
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
                    min={range().shortest}
                    max={Math.max(scene().initialDuration * 3, scene().durationInFrames)}
                    step={1}
                    value={scene().durationInFrames}
                    shown={seconds(scene().durationInFrames)}
                    onChange={(value) => session.setTiming(scene(), "durationInFrames", value)}
                  />
                )}
              </Field>
              <Show when={scene().hasTransition}>
                <Field
                  label="Transition"
                  changed={
                    scene().overlap !== Math.min(range().longestOverlap, scene().initialOverlap)
                  }
                  reset={() =>
                    session.setTiming(
                      scene(),
                      "overlap",
                      Math.min(range().longestOverlap, scene().initialOverlap),
                    )
                  }
                >
                  {(id) => (
                    <Slider
                      id={id}
                      min={1}
                      max={range().longestOverlap}
                      step={1}
                      value={scene().overlap}
                      shown={seconds(scene().overlap)}
                      onChange={(value) => session.setTiming(scene(), "overlap", value)}
                    />
                  )}
                </Field>
              </Show>
              <div class="settings">
                <For each={scene().settings} keyed={(setting) => `${scene().key}.${setting.key}`}>
                  {(setting) => (
                    <Field
                      label={setting().label}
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
                          onChange={(value) =>
                            session.setSetting(scene(), setting().key, value, setting().initial)
                          }
                        />
                      )}
                    </Field>
                  )}
                </For>
              </div>
            </Show>
          </>
        )}
      </Show>
    </aside>
  );
}

let fields = 0;
function Field(props: {
  label: string;
  changed: boolean;
  reset: () => void;
  children: (id: string) => JSX.Element;
}) {
  const id = `field-${++fields}`;
  return (
    <div class="field">
      <label for={id}>{props.label}</label>
      <button
        type="button"
        class="reset"
        aria-label={`Reset ${props.label.toLowerCase()}`}
        hidden={!props.changed}
        onClick={props.reset}
      >
        Reset
      </button>
      {props.children(id)}
    </div>
  );
}

function Control(props: {
  id: string;
  setting: SettingInfo;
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
          min={props.setting.min!}
          max={props.setting.max!}
          step={props.setting.step ?? 1}
          value={props.setting.value as number}
          shown={number(props.setting.value as number)}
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
        <div class="color">
          <input
            type="color"
            aria-label={`Pick ${props.setting.label.toLowerCase()}`}
            value={text()}
            onInput={(event) => props.onChange(event.currentTarget.value)}
          />
          <input
            id={props.id}
            type="text"
            spellcheck={false}
            value={text()}
            onInput={(event) => {
              const value = event.currentTarget.value.trim();
              if (/^#[\da-f]{6}$/i.test(value)) props.onChange(value.toLowerCase());
            }}
            onBlur={(event) => (event.currentTarget.value = text())}
          />
        </div>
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

function Slider(props: {
  id: string;
  min: number;
  max: number;
  step: number;
  value: number;
  shown: string;
  onChange: (value: number) => void;
}) {
  const filled = () => (props.value - props.min) / Math.max(props.max - props.min, 1e-9);
  return (
    <div class="slider">
      <input
        id={props.id}
        type="range"
        min={props.min}
        max={props.max}
        step={props.step}
        value={props.value}
        aria-valuetext={props.shown}
        style={{ "--filled": filled() }}
        onInput={(event) => props.onChange(event.currentTarget.valueAsNumber)}
      />
      <output for={props.id}>{props.shown}</output>
    </div>
  );
}
