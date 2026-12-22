#!/usr/bin/env node
/**
 * Self-contained Skill CLI launcher for `npx skills add Spearmintai/wind.ai -g`.
 * Resolves the bundled runtime inside `skills/wind/scripts/runtime/` so the skill works
 * immediately even when installed standalone without `npm publish` or `git clone`.
 */
import './runtime/bin/wind.mjs';
