import { createMemo, createRoot, createSignal, flush, untrack } from "solid-js";
import type { JSX } from "@solidjs/web";
import type { Scene } from "./components.tsx";
import { transitionOf, type Transition } from "./transitions.ts";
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
export type Edits = {
  /** Scene keys, when their order differs. */
  order?: string[];
  scenes?: Record<string, SceneEdits>;
};
export type SceneEdits = {
  durationInFrames?: number;
  overlap?: number;
  /** `none` is a plain cut. */
  transition?: TransitionChoice;
  settings?: Record<string, unknown>;
};
export type TransitionChoice = { type: string; from?: string };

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
  /** Its place in the code, which stays the same when the scene moves. */
  id: number;
  /** Missing for scenes that are not declared with `editable`. */
  key?: string;
  name: string;
  start: number;
  durationInFrames: number;
  initialDuration: number;
  overlap: number;
  initialOverlap: number;
  /** `custom` is one written in the code. */
  transition: TransitionChoice;
  initialTransition: TransitionChoice;
  settings: SettingInfo[];
};

type Source = {
  key: string;
  id: number;
  code: EditableScene<Settings>;
  scene: Scene;
  transition: () => Transition | undefined;
};
const sources = new WeakMap<
  readonly Scene[],
  { ordered: () => Source[]; read: () => Edits; write: (edits: Edits) => void }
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
  const all = Object.entries(scenes).map(([key, code], id): Source => {
    const self = { key, id, code: code as unknown as EditableScene<Settings> } as Source;
    const values = {};
    for (const [name, setting] of Object.entries(self.code.settings ?? {}))
      Object.defineProperty(values, name, {
        enumerable: true,
        get: () => {
          const saved = read().scenes?.[key]?.settings?.[name];
          return typeof saved === typeof initial(setting) ? saved : initial(setting);
        },
      });
    self.scene = {
      get durationInFrames() {
        return length(self);
      },
      get overlap() {
        return overlaps().get(self) || undefined;
      },
      // The first scene has nothing to take over from.
      get transition() {
        return overlaps().get(self) ? self.transition() : undefined;
      },
      render: () => self.code.render(values),
    };
    self.transition = shared(() => {
      const chosen = read().scenes?.[key]?.transition;
      if (chosen?.type === "none") return undefined;
      return (chosen && transitionOf(chosen)) ?? self.code.transition;
    });
    return self;
  });
  const saved = (source: Source, name: "durationInFrames" | "overlap") => {
    const value = read().scenes?.[source.key]?.[name];
    return Number.isSafeInteger(value) && value! > 0 ? value : undefined;
  };
  const length = (source: Source) =>
    saved(source, "durationInFrames") ?? source.code.durationInFrames;
  // Every scene of every picture reads these, so they are worked out once per change.
  const ordered = shared(() => sortScenes(all, read().order));
  /** A scene that moved can meet a shorter neighbor, so its overlap shrinks to fit. */
  const overlaps = shared(() => {
    const result = new Map<Source, number>();
    let room = 0;
    for (const source of ordered()) {
      const chosen = read().scenes?.[source.key]?.transition?.type;
      const wanted =
        chosen === "none"
          ? 0
          : (saved(source, "overlap") ?? source.code.overlap ?? (chosen ? newOverlap : 0));
      const overlap = Math.min(wanted, room, length(source));
      result.set(source, overlap);
      room = length(source) - overlap;
    }
    return result;
  });
  const result: Scene[] = [];
  all.forEach((_, i) =>
    Object.defineProperty(result, i, { enumerable: true, get: () => ordered()[i]!.scene }),
  );
  sources.set(result, {
    ordered,
    read,
    write: (next) => {
      write(() => next);
      flush();
    },
  });
  return result;
}

/** Frames of a transition that is added to a plain cut. */
const newOverlap = 15;
function choiceOf(transition: Transition | undefined): TransitionChoice {
  if (!transition) return { type: "none" };
  const { type = "custom", from } = transition;
  return from ? { type, from } : { type };
}

/** A memo that lives as long as the module. */
const shared = <T>(read: () => T) => createRoot(() => createMemo(read));

/** Saved order first; a scene that is new in the code goes after the one before it there. */
function sortScenes(all: Source[], order: unknown) {
  if (!Array.isArray(order)) return all;
  const sorted = [...new Set(order)]
    .map((key) => all.find((source) => source.key === key))
    .filter((source) => source !== undefined);
  for (const source of all) {
    if (sorted.includes(source)) continue;
    sorted.splice(source.id === 0 ? 0 : sorted.indexOf(all[source.id - 1]!) + 1, 0, source);
  }
  return sorted;
}

export const editsOf = (scenes: readonly Scene[]) => untrack(() => sources.get(scenes)?.read()) ?? {};
export const applyEdits = (scenes: readonly Scene[], edits: Edits) => sources.get(scenes)?.write(edits);

/** Plain data about the scenes, for the editor. */
export function describeScenes(scenes: readonly Scene[]): SceneInfo[] {
  return untrack(() => {
    const { starts } = layoutSeries(scenes);
    const editing = sources.get(scenes);
    const order = editing?.ordered();
    return scenes.map((scene, i) => {
      const source = order?.[i];
      const { durationInFrames, overlap = 0 } = scene;
      const saved = source && editing!.read().scenes?.[source.key]?.settings;
      return {
        id: source?.id ?? i,
        key: source?.key,
        name: source ? title(source.key) : `Scene ${i + 1}`,
        start: starts[i]!,
        durationInFrames,
        initialDuration: source?.code.durationInFrames ?? durationInFrames,
        overlap,
        initialOverlap: source?.code.overlap ?? overlap,
        transition: choiceOf(scene.transition),
        initialTransition: choiceOf(source ? source.code.transition : scene.transition),
        settings: Object.entries(source?.code.settings ?? {}).map(([name, setting]) =>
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
