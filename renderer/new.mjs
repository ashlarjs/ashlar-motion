import { cp, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const template = fileURLToPath(new URL("../template", import.meta.url));
const sizes = { wide: [1920, 1080], tall: [1080, 1920], square: [1080, 1080] };

/**
 * Start a video project in a new or empty folder.
 *
 * @param {{ folder: string, size?: "wide" | "tall" | "square" }} options
 */
export async function create({ folder, size = "wide" }) {
  if (!Object.hasOwn(sizes, size)) throw new Error("The size is wide, tall or square");
  const target = resolve(folder);
  const existing = await readdir(target).catch((error) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  if (existing.some((name) => name !== ".git")) throw new Error(`${folder} is not empty`);
  await mkdir(target, { recursive: true });
  // npm leaves some file names out of packages, so these two have others in the template.
  await cp(template, target, {
    recursive: true,
    filter: (source) => !["package.json.txt", "gitignore"].includes(basename(source)),
  });
  await cp(join(template, "gitignore"), join(target, ".gitignore"));

  const [width, height] = sizes[size];
  const main = join(target, "main.tsx");
  const text = await readFile(main, "utf8");
  await writeFile(main, text.replace("width: 1920, height: 1080", `width: ${width}, height: ${height}`));

  const own = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  const manifest = JSON.parse(await readFile(join(template, "package.json.txt"), "utf8"));
  manifest.name = basename(target).toLowerCase().replace(/[^a-z\d]+/g, "-").replace(/^-|-$/g, "") || "video";
  manifest.dependencies["@ashlarjs/motion"] = `^${own.version}`;
  await writeFile(join(target, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  const manager = /^(pnpm|yarn|bun)\//.exec(process.env.npm_config_user_agent ?? "")?.[1] ?? "npm";
  return { folder: target, manager };
}
