import fs from "node:fs";
import path from "node:path";
import yamlModule from "./yamlModule.js";

/**
 * 三类构建产物（browserify 打包、vendor 从 node_modules 读取、packages/ 各包构建）清单的
 * 单一数据来源：browserify 与 vendor 的 targets.yaml 自带 gadget 归属，packages/<name>/
 * artifacts.yaml 声明该包的产物文件名（新增包只需添加声明文件，无需改本模块）。
 * 产物不入库后，definition.yaml 的 `_files` 对账以「目录扫描 ∪ 本清单」为准，
 * 见 scripts/generateGadgetsDefinition/。
 * @returns {Promise<Map<string, string[]>>} gadget 名 -> 产物文件名列表
 */
export const artifactManifest = async () => {
    const manifest = new Map();
    const add = (gadget, fileName) => {
        if (!manifest.has(gadget)) {
            manifest.set(gadget, []);
        }
        manifest.get(gadget).push(fileName);
    };
    for (const { gadget: { name, fileName } } of await yamlModule.readFile("scripts/browserify/targets.yaml")) {
        add(name, fileName);
    }
    for (const { gadget: { name, fileName } } of await yamlModule.readFile("scripts/vendor/targets.yaml")) {
        add(name, fileName);
    }
    const packageDirents = await fs.promises.readdir("packages", { withFileTypes: true });
    for (const { name } of packageDirents.filter((dirent) => dirent.isDirectory())) {
        const artifactsPath = path.join("packages", name, "artifacts.yaml");
        // 仅「声明文件不存在」（ENOENT）表示该目录是非 gadget 包（如纯工具包），允许跳过；
        // 其余读取错误（YAML 语法、权限等）必须抛出：静默跳过会让 manifest 缺条目，
        // definition.yaml 的 _files 对账将把产物判为不存在而误删（gadget 注册丢失）
        const artifacts = await yamlModule.readFile(artifactsPath).catch((error) => {
            if (error?.code === "ENOENT") {
                return null;
            }
            throw error;
        });
        if (artifacts === null) {
            continue;
        }
        if (!Array.isArray(artifacts) || !artifacts.every((fileName) => typeof fileName === "string")) {
            throw new Error(`${artifactsPath.replaceAll("\\", "/")}: 产物声明必须是字符串数组（各产物文件名的列表）`);
        }
        for (const fileName of artifacts) {
            add(name, fileName);
        }
    }
    return manifest;
};

/**
 * 产物对账：dist/_generated/gadgets 下实际存在的产物必须全部出现在 artifactManifest 汇总的
 * 清单中。新增包忘写 packages/<name>/artifacts.yaml（或 targets.yaml 漏条目）时，
 * generateGadgetsDefinition 会把 definition.yaml `_files` 里的产物条目判为 unexist 而静默
 * 删除（gadget 注册丢失），本校验在构建链尾提前拦截。
 * 默认只校验「磁盘 ⊆ 清单」：单独执行 package:build 时磁盘上只有 packages 产物，
 * 「清单 ⊆ 磁盘」由全量构建链完整性保证。全量构建（buildArtifacts）会先清空产物目录，
 * 再传入 checkMissing 额外校验「清单 ⊆ 磁盘」，拦截声明了但未生成或已失效的产物条目。
 * @param {{ checkMissing?: boolean }} [options] 是否同时校验清单中的产物都已落盘
 * @returns {Promise<void>} 存在未声明产物，或开启 checkMissing 时存在缺失产物，则抛错
 */
export const assertGeneratedArtifactsDeclared = async ({ checkMissing = false } = {}) => {
    const manifest = await artifactManifest();
    const root = path.join("dist", "_generated", "gadgets");
    const undeclared = [];
    const found = new Set();
    const walk = async (dir) => {
        for (const dirent of await fs.promises.readdir(dir, { withFileTypes: true })) {
            const entryPath = path.join(dir, dirent.name);
            if (dirent.isDirectory()) {
                await walk(entryPath);
            } else {
                const gadget = path.relative(root, dir).replaceAll("\\", "/");
                const relativePath = path.posix.join(gadget, dirent.name);
                found.add(relativePath);
                if (!(manifest.get(gadget) ?? []).includes(dirent.name)) {
                    undeclared.push(relativePath);
                }
            }
        }
    };
    await walk(root);
    const missing = checkMissing
        ? [...manifest].flatMap(([gadget, files]) => files.map((fileName) => path.posix.join(gadget, fileName))).filter((file) => !found.has(file))
        : [];
    const errors = [];
    if (undeclared.length > 0) {
        errors.push([
            "dist/_generated/gadgets 下存在未在产物清单中声明的产物，",
            "generateGadgetsDefinition 会因此把对应 `_files` 条目判为 unexist 而静默删除（gadget 注册丢失）；",
            "packages 类请在 packages/<包名>/artifacts.yaml 补声明，browserify/vendor 类请补对应 targets.yaml 条目：",
            undeclared.join(", "),
        ].join("\n"));
    }
    if (missing.length > 0) {
        errors.push([
            "dist/_generated/gadgets 下缺少产物清单中已声明但未生成的产物：",
            "请检查对应构建步骤是否成功，或移除无效的 targets.yaml / artifacts.yaml 声明：",
            missing.join(", "),
        ].join("\n"));
    }
    if (errors.length > 0) {
        throw new Error(errors.join("\n=============\n"));
    }
};

export default artifactManifest;
