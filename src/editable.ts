import { createSignal, flush, untrack } from "solid-js";
import type { JSX } from "@solidjs/web";
import type { Scene } from "./components.tsx";
import type { Transition } from "./transitions.ts";
import { layoutSeries } from "./time.ts";

/** A value the editor can change: a plain default, or a default with limits or choices. */
export type Setting =
  | string
  | number
  | boolean
  | { value: number; min?: number; max?: number; step?: number; label?: string }
  | { value: string; options?: readonly string[]; label?: string }
  | { value: boolean; label?: string };
type Settings = Record<string, Setting>;
type Widen<T> = T extends string ? string : T extends number ? number : T extends boolean ? boolean : never;
export type SettingValues<S> = {
  readonly [K in keyof S]: Widen<S[K] extends { value: infer V } ? V : S[K]>;
};

/** What the editor saves: only the values that differ from the code. */
export type Edits = Record<
  string,
  { durationInFrames?: number; overlap?: number; settings?: Record<string, unknown> }
>;

export type EditableScene<S> = {
  durationInFrames: number;
  overlap?: number;
  transition?: Transition;
  settings?: S;
  render: (settings: SettingValues<S>) => JSX.Element;
};

export type SettingInfo = {
  key: string;
  label: string;
  kind: "text" | "color" | "number" | "switch" | "choice";
  value: string | number | boolean;
  initial: string | number | boolean;
  min?: number;
  max?: number;
  step?: number;
  options?: readonly string[];
};
export type SceneInfo = {
  /** Missing for scenes that are not declared with `editable`. */
  key?: string;
  name: string;
  start: number;
  durationInFrames: number;
  initialDuration: number;
  overlap: number;
  initialOverlap: number;
  hasTransition: boolean;
  settings: SettingInfo[];
};

const sources = new WeakMap<
  readonly Scene[],
  { scenes: [string, EditableScene<Settings>][]; read: () => Edits; write: (edits: Edits) => void }
>();

/**
 * Scenes that `ashlar-motion edit` can change. `edits` is the JSON file that the editor writes;
 * a scene's key is its name there, so keep it when you change the scene.
 */
export function editable<S extends Record<string, Settings>>(
  edits: unknown,
  scenes: { [K in keyof S]: EditableScene<S[K]> },
): Scene[] {
  const [read, write] = createSignal<Edits>(isRecord(edits) ? (edits as Edits) : {});
  const entries = Object.entries(scenes) as unknown as [string, EditableScene<Settings>][];
  const result = entries.map(([key, scene]): Scene => {
    const frames = (name: "durationInFrames" | "overlap", least: number) => {
      const saved = read()[key]?.[name];
      return Number.isSafeInteger(saved) && saved! >= least ? saved : undefined;
    };
    const values = {};
    for (const [name, setting] of Object.entries(scene.settings ?? {}))
      Object.defineProperty(values, name, {
        enumerable: true,
        get: () => {
          const saved = read()[key]?.settings?.[name];
          return typeof saved === typeof initial(setting) ? saved : initial(setting);
        },
      });
    return {
      get durationInFrames() {
        return frames("durationInFrames", 1) ?? scene.durationInFrames;
      },
      get overlap() {
        return frames("overlap", 1) ?? scene.overlap;
      },
      transition: scene.transition,
      render: () => scene.render(values),
    };
  });
  sources.set(result, {
    scenes: entries,
    read,
    write: (next) => {
      write(() => next);
      flush();
    },
  });
  return result;
}

export const editsOf = (scenes: readonly Scene[]) => untrack(() => sources.get(scenes)?.read()) ?? {};
export const applyEdits = (scenes: readonly Scene[], edits: Edits) => sources.get(scenes)?.write(edits);

/** Plain data about the scenes, for the editor. */
export function describeScenes(scenes: readonly Scene[]): SceneInfo[] {
  return untrack(() => {
    const { starts } = layoutSeries(scenes);
    return scenes.map((scene, i) => {
      const [key, source] = sources.get(scenes)?.scenes[i] ?? [];
      const { durationInFrames, overlap = 0 } = scene;
      const saved = key === undefined ? undefined : sources.get(scenes)!.read()[key]?.settings;
      return {
        key,
        name: key === undefined ? `Scene ${i + 1}` : title(key),
        start: starts[i]!,
        durationInFrames,
        initialDuration: source?.durationInFrames ?? durationInFrames,
        overlap,
        initialOverlap: source?.overlap ?? overlap,
        hasTransition: scene.transition !== undefined,
        settings: Object.entries(source?.settings ?? {}).map(([name, setting]) =>
          describe(name, setting, saved?.[name]),
        ),
      };
    });
  });
}

function describe(key: string, setting: Setting, saved: unknown): SettingInfo {
  const value = initial(setting);
  const { label = title(key), ...limits } = (typeof setting === "object" ? setting : {}) as {
    label?: string;
    options?: readonly string[];
  };
  const kind =
    typeof value === "number"
      ? "number"
      : typeof value === "boolean"
        ? "switch"
        : limits.options
          ? "choice"
          : /^#[\da-f]{6}$/i.test(value)
            ? "color"
            : "text";
  const current = typeof saved === typeof value ? (saved as typeof value) : value;
  return { ...limits, key, label, kind, value: current, initial: value };
}

const initial = (setting: Setting) => (typeof setting === "object" ? setting.value : setting);
const isRecord = (value: unknown) =>
  typeof value === "object" && value !== null && !Array.isArray(value);
/** "lineColor" becomes "Line color". */
function title(key: string) {
  const words = key.replace(/([a-z\d])([A-Z])/g, "$1 $2").replace(/[-_]+/g, " ").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
