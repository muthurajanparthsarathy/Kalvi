/** The shared animation engine — imported by the server (validation, generator, render worker) and the browser editor. */
export * from './types.js';
export * from './timeline.js';
export * from './render.js';
export * from './factory.js';
export * from './themes.js';
export { ICONS } from './icons.js';
export { generate, pickTemplate, fitDuration, scaleScene, NeedsOutline, type GenerateOptions, type GenerateResult } from './generator/generate.js';
export { listTemplates, getTemplate, registerTemplate, type EduTemplate, type TemplateField, type BuildContext } from './generator/registry.js';
export { analyze, type GenInput, type Analysis } from './generator/analyze.js';
export { evalSteps, loopSumOf } from './generator/programming.js';
export { splitDescription, repairScene, facts, backgroundIn, onlyColour, itemColours } from './generator/repair.js';
export { colorHex, COLORS } from './generator/plan.js';
export { buildFromPlan, scenePlan, PLAN_KINDS, PLAN_CATALOGUE, type ScenePlan, type PlanItem } from './generator/plan.js';
export { algoOf, readAsk, type Algo, type DsaAsk } from './generator/dsa/read.js';
export { tracePython, parsePython, PyError, type Trace, type TraceStep } from './generator/trace/python.js';
export { traceScenes, asksForProgram, wantsNoCode, type Picture, type ProgramInfo } from './generator/trace/scenes.js';
export { recipeFor, standardRecipe, type Recipe } from './generator/trace/recipes.js';
