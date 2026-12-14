import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";
import JSZip from "jszip";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const repoRoot = path.resolve(rootDir, "..");

const pbivizMeta = JSON.parse(fs.readFileSync(path.join(rootDir, "pbiviz.json"), "utf8"));
const capabilities = JSON.parse(fs.readFileSync(path.join(rootDir, pbivizMeta.capabilities), "utf8"));
const cssContent = fs.readFileSync(path.join(rootDir, pbivizMeta.style), "utf8");

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const tBuf = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([tBuf, data])), 0);
  return Buffer.concat([len, tBuf, data, crc]);
}

function createIconPngBase64() {
  const size = 20;
  const rows = [];
  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(1 + size * 4);
    row[0] = 0; // filter None
    for (let x = 0; x < size; x++) {
      const off = 1 + x * 4;
      const inBar1 = x >= 2 && x <= 5 && y >= 11 && y <= 17;
      const inBar2 = x >= 8 && x <= 11 && y >= 7 && y <= 17;
      const inBar3 = x >= 14 && x <= 17 && y >= 3 && y <= 17;
      if (inBar3) {
        row[off] = 37; row[off + 1] = 99; row[off + 2] = 235; row[off + 3] = 255;
      } else if (inBar2) {
        row[off] = 16; row[off + 1] = 185; row[off + 2] = 129; row[off + 3] = 255;
      } else if (inBar1) {
        row[off] = 245; row[off + 1] = 158; row[off + 2] = 11; row[off + 3] = 255;
      } else {
        row[off] = 15; row[off + 1] = 23; row[off + 2] = 42; row[off + 3] = 230;
      }
    }
    rows.push(row);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.concat(rows);
  const idat = zlib.deflateSync(raw);
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
  return `data:image/png;base64,${png.toString("base64")}`;
}

async function build() {
  console.log("1. Type-checking DocDash Universal Power BI Visual (TypeScript)...");
  execSync("npx tsc --noEmit", { cwd: rootDir, stdio: "inherit" });

  const { guid, name, displayName, visualClassName, version, description, supportUrl, gitHubUrl } = pbivizMeta.visual;
  const tmpDir = path.join(rootDir, ".tmp");
  fs.mkdirSync(tmpDir, { recursive: true });

  const pluginEntry = `import { ${visualClassName} } from "../src/visual";
import type powerbiVisualsApi from "powerbi-visuals-api";
type IVisualPlugin = powerbiVisualsApi.visuals.plugins.IVisualPlugin;
type VisualConstructorOptions = powerbiVisualsApi.extensibility.visual.VisualConstructorOptions;
type DialogConstructorOptions = powerbiVisualsApi.extensibility.visual.DialogConstructorOptions;

var powerbiKey: any = "powerbi";
var powerbi: any = window[powerbiKey];
var ${guid}: IVisualPlugin = {
  name: '${guid}',
  displayName: '${displayName}',
  class: '${visualClassName}',
  apiVersion: '${pbivizMeta.apiVersion}',
  create: (options?: VisualConstructorOptions) => {
    if (${visualClassName}) {
      return new ${visualClassName}(options);
    }
    throw 'Visual instance not found';
  },
  createModalDialog: (dialogId: string, options: DialogConstructorOptions, initialState: object) => {
    const dialogRegistry = (globalThis as any).dialogRegistry;
    if (dialogRegistry && dialogId in dialogRegistry) {
      new dialogRegistry[dialogId](options, initialState);
    }
  },
  custom: true
};
if (typeof powerbi !== "undefined") {
  powerbi.visuals = powerbi.visuals || {};
  powerbi.visuals.plugins = powerbi.visuals.plugins || {};
  powerbi.visuals.plugins["${guid}"] = ${guid};
}
export default ${guid};
`;

  const entryPath = path.join(tmpDir, "visualPlugin.ts");
  fs.writeFileSync(entryPath, pluginEntry, "utf8");

  console.log("2. Bundling TypeScript visual with esbuild...");
  const result = await esbuild.build({
    entryPoints: [entryPath],
    bundle: true,
    write: false,
    format: "iife",
    globalName: guid,
    target: ["es2020"],
    platform: "browser",
    minify: true,
    legalComments: "none",
    loader: { ".ts": "ts" },
  });

  const jsContent = result.outputFiles[0].text;
  const iconBase64 = createIconPngBase64();

  const pbivizConfig = {
    visual: {
      name,
      displayName,
      guid,
      visualClassName,
      version,
      description,
      supportUrl: supportUrl || "",
      gitHubUrl: gitHubUrl || "",
      gitHubUrl2: undefined,
    },
    author: pbivizMeta.author,
    apiVersion: pbivizMeta.apiVersion,
    style: pbivizMeta.style,
    stringResources: {},
    capabilities,
    content: {
      js: jsContent,
      css: cssContent,
      iconBase64,
    },
    visualEntryPoint: "",
    externalJS: [],
    assets: {
      icon: pbivizMeta.assets?.icon || "assets/icon.png",
    },
  };
  delete pbivizConfig.visual.gitHubUrl2;

  const packageJsonObj = {
    version,
    author: pbivizMeta.author,
    resources: [
      {
        resourceId: "rId0",
        sourceType: 5,
        file: `resources/${guid}.pbiviz.json`,
      },
    ],
    visual: pbivizConfig.visual,
    metadata: {
      pbivizjson: {
        resourceId: "rId0",
      },
    },
  };

  const packageJsonStr = JSON.stringify(packageJsonObj, null, 2);
  const pbivizJsonStr = JSON.stringify(pbivizConfig);

  const zip = new JSZip();
  zip.file("package.json", packageJsonStr);
  zip.folder("resources").file(`${guid}.pbiviz.json`, pbivizJsonStr);
  const pbivizBuffer = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });

  const distDir = path.join(rootDir, "dist");
  const distResDir = path.join(distDir, "unpacked", "resources");
  fs.mkdirSync(distResDir, { recursive: true });
  fs.writeFileSync(path.join(distDir, `${guid}.${version}.pbiviz`), pbivizBuffer);
  fs.writeFileSync(path.join(distDir, "unpacked", "package.json"), packageJsonStr, "utf8");
  fs.writeFileSync(path.join(distResDir, `${guid}.pbiviz.json`), pbivizJsonStr, "utf8");

  // Sync compiled custom visual artifacts into backend assets for runtime PBIP/PBIVIZ export
  const backendAssetDir = path.join(repoRoot, "backend", "services", "powerbi", "assets", guid);
  fs.mkdirSync(path.join(backendAssetDir, "resources"), { recursive: true });
  fs.writeFileSync(path.join(backendAssetDir, `${guid}.${version}.pbiviz`), pbivizBuffer);
  fs.writeFileSync(path.join(backendAssetDir, "package.json"), packageJsonStr, "utf8");
  fs.writeFileSync(path.join(backendAssetDir, "resources", `${guid}.pbiviz.json`), pbivizJsonStr, "utf8");

  console.log(`Built ${guid}.${version}.pbiviz (${(pbivizBuffer.length / 1024).toFixed(1)} KB, JS ${(jsContent.length / 1024).toFixed(1)} KB)`);
}

build().catch((err) => {
  console.error(err);
  process.exit(1);
});
