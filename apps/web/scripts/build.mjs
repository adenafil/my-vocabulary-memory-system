#!/usr/bin/env node
// Cloudflare Pages runs one build command, so the typecheck and Vite build run
// side by side instead of one after the other: they only read the sources and
// neither needs the other's output. The deploy still fails if either fails —
// esbuild strips types without checking them, so tsc remains the gate.
import { spawn } from "node:child_process";

const tasks = [
  { name: "typecheck", command: "tsc", args: ["-b", "--pretty", "false"] },
  { name: "vite", command: "vite", args: ["build"] },
];

const results = await Promise.all(tasks.map(task => new Promise(resolve => {
  const child = spawn(task.command, task.args, { stdio: "inherit", shell: process.platform === "win32" });
  child.once("error", error => {
    console.error(`[build] could not start ${task.name}: ${error.message}`);
    resolve({ name: task.name, code: 1 });
  });
  child.once("close", code => resolve({ name: task.name, code: code ?? 1 }));
})));

const failed = results.filter(result => result.code !== 0);
for (const result of failed) console.error(`[build] ${result.name} failed with exit code ${result.code}`);
process.exitCode = failed.length > 0 ? 1 : 0;
