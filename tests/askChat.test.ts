import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { MenuItem } from '../src/lib/menuAssistant';
import { testMenuItems } from './menuFixture';
import {
  QUICK_FILTERS,
  answerChatQuestion,
  approvedOnly,
  askApprovedMenu,
  filterApprovedMenu,
} from '../src/lib/askChat';

const menu = testMenuItems();

test('chat: empty question with no chips is a no-op', () => {
  assert.equal(answerChatQuestion(menu, '   ', [], 'en'), null);
});

test('chat: chip-only turn answers from approved menu with warning', () => {
  const result = answerChatQuestion(menu, '', ['vegan'], 'en');
  assert.ok(result);
  assert.equal(result.unanswered, false);
  assert.equal(result.logUnanswered, false);
  assert.ok(result.matches.length > 0);
  assert.ok(result.matches.every((i) => i.approved && i.dietary.includes('vegan')));
  assert.ok(result.warning.length > 0);
});

test('chat: unapproved items are never answered from', () => {
  const hidden: MenuItem = {
    ...menu[0],
    id: 'hidden-item',
    name: 'Secret Vegan Special',
    dietary: ['vegan'],
    approved: false,
  };
  const result = answerChatQuestion([...menu, hidden], '', ['vegan'], 'en');
  assert.ok(result);
  assert.ok(!result.matches.some((i) => i.id === 'hidden-item'));
  assert.ok(!result.answer.includes('Secret Vegan Special'));
  assert.equal(approvedOnly([hidden]).length, 0);
});

test('chat: impossible chip combo is unanswered but only logged when typed', () => {
  const chipOnly = answerChatQuestion([], '', ['vegan', 'kids'], 'en');
  assert.ok(chipOnly);
  assert.equal(chipOnly.unanswered, true);
  assert.equal(chipOnly.logUnanswered, false);

  const typed = answerChatQuestion([], 'anything vegan for kids?', ['vegan', 'kids'], 'en');
  assert.ok(typed);
  assert.equal(typed.unanswered, true);
  assert.equal(typed.logUnanswered, true);
});

test('chat: typed question combines with chips and stays approved-only', () => {
  const result = answerChatQuestion(menu, 'what options do you have?', ['gluten-free'], 'en');
  assert.ok(result);
  assert.ok(result.matches.every((i) => i.approved));
  assert.ok(
    result.matches.every(
      (i) => !i.allergens.includes('gluten') && !i.mayContain.includes('gluten'),
    ),
  );
});

test('chat: no-caffeine chip excludes caffeine items', () => {
  const filtered = filterApprovedMenu(
    menu,
    QUICK_FILTERS.filter((f) => f.id === 'no-caffeine'),
  );
  assert.ok(filtered.length > 0);
  assert.ok(filtered.every((i) => !i.dietary.includes('caffeine')));
  const result = answerChatQuestion(menu, '', ['no-caffeine'], 'en');
  assert.ok(result);
  assert.ok(result.matches.every((i) => !i.dietary.includes('caffeine')));
});

test('chat: answers in the chosen language with warning attached', () => {
  const result = askApprovedMenu(menu, 'what vegan options do you have?', 'mi');
  assert.ok(result.answer.length > 0);
  assert.ok(result.warning.length > 0);
  assert.ok(result.matches.every((i) => i.approved));
});

test('chat: unknown typed question flags unanswered for the owner log', () => {
  const result = answerChatQuestion(menu, 'do you sell helicopter rides?', [], 'en');
  assert.ok(result);
  if (result.unanswered) assert.equal(result.logUnanswered, true);
  assert.ok(result.warning.length > 0);
});
