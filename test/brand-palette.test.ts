import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../src/app/globals.css', import.meta.url), 'utf8');
const themeToggle = readFileSync(new URL('../src/components/common/ThemeToggle.tsx', import.meta.url), 'utf8');

function extractBlock(selector: string): string {
  const selectorPattern = selector === '.dark' ? '\\.dark' : ':root';
  const match = css.match(new RegExp('^\\s*' + selectorPattern + '\\s*\\{([\\s\\S]*?)^\\s*\\}', 'm'));
  assert.ok(match?.[1], 'Expected CSS token block for ' + selector);
  return match[1];
}

function readRgbToken(block: string, name: string): [number, number, number] {
  const match = block.match(new RegExp('--' + name + ':\\s*(\\d{1,3})\\s+(\\d{1,3})\\s+(\\d{1,3})\\s*;'));
  assert.ok(match, 'Expected --' + name + ' RGB token');
  const values = match.slice(1, 4).map(Number);
  assert.ok(values.every((value) => value >= 0 && value <= 255), '--' + name + ' channels must be between 0 and 255');
  return values as [number, number, number];
}

function linearize(channel: number): number {
  const normalized = channel / 255;
  return normalized <= 0.04045
    ? normalized / 12.92
    : ((normalized + 0.055) / 1.055) ** 2.4;
}

function luminance([red, green, blue]: [number, number, number]): number {
  return (
    0.2126 * linearize(red) +
    0.7152 * linearize(green) +
    0.0722 * linearize(blue)
  );
}

function contrastRatio(
  foreground: [number, number, number],
  background: [number, number, number],
): number {
  const values = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (values[0] + 0.05) / (values[1] + 0.05);
}

function assertTextContrast(
  theme: string,
  label: string,
  foreground: [number, number, number],
  background: [number, number, number],
): void {
  const ratio = contrastRatio(foreground, background);
  assert.ok(
    ratio >= 4.5,
    theme + ' ' + label + ' contrast must meet WCAG AA 4.5:1; received ' + ratio.toFixed(2) + ':1',
  );
}

const light = extractBlock(':root');
const dark = extractBlock('.dark');

assert.deepEqual(readRgbToken(light, 'paper'), [247, 242, 232], 'Light mode uses the cream canvas');
assert.deepEqual(readRgbToken(light, 'brand'), [22, 50, 79], 'Light mode uses deep navy');
assert.deepEqual(readRgbToken(light, 'accent'), [196, 75, 68], 'Light mode uses AA-safe coral');
assert.deepEqual(readRgbToken(light, 'muted'), [95, 109, 124], 'Light mode uses readable muted text');
assert.deepEqual(readRgbToken(dark, 'paper'), [16, 31, 48], 'Dark mode uses a navy canvas');
assert.deepEqual(readRgbToken(dark, 'ink'), [247, 242, 232], 'Dark mode keeps cream text');
assert.deepEqual(readRgbToken(dark, 'accent'), [255, 131, 121], 'Dark mode uses brighter coral');

assertTextContrast('Light', 'primary text on page', readRgbToken(light, 'ink'), readRgbToken(light, 'paper'));
assertTextContrast('Light', 'muted text on page', readRgbToken(light, 'muted'), readRgbToken(light, 'paper'));
assertTextContrast('Light', 'primary text on cards', readRgbToken(light, 'ink'), readRgbToken(light, 'surface'));
assertTextContrast('Light', 'primary button label', readRgbToken(light, 'brand-fg'), readRgbToken(light, 'brand'));
assertTextContrast('Light', 'coral button label', readRgbToken(light, 'accent-fg'), readRgbToken(light, 'accent'));

assertTextContrast('Dark', 'primary text on page', readRgbToken(dark, 'ink'), readRgbToken(dark, 'paper'));
assertTextContrast('Dark', 'muted text on page', readRgbToken(dark, 'muted'), readRgbToken(dark, 'paper'));
assertTextContrast('Dark', 'primary text on cards', readRgbToken(dark, 'ink'), readRgbToken(dark, 'surface'));
assertTextContrast('Dark', 'primary button label', readRgbToken(dark, 'brand-fg'), readRgbToken(dark, 'brand'));
assertTextContrast('Dark', 'coral button label', readRgbToken(dark, 'accent-fg'), readRgbToken(dark, 'accent'));

assert.ok(css.includes('prefers-reduced-motion: reduce'), 'Reduced-motion support remains present');
assert.ok(!themeToggle.includes('bg-cream'), 'Cream surfaces must use the existing bg-paper Tailwind token');
assert.ok(themeToggle.includes('light mode (cream)'), 'Theme control announces the new cream palette');

console.log('PASS: Navy, cream and coral tokens meet 4.5:1 text contrast in light and dark modes.');
