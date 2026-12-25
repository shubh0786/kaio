import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCompliance,
  dueTodayTasks,
  isDueTask,
  type TaskStatus,
} from '../src/lib/compliance';

const task = (id: string, status: TaskStatus) => ({ id, status });

test('due = not completed; overdue is a subset, never additive', () => {
  const tasks = [
    task('a', 'completed'),
    task('b', 'completed'),
    task('c', 'due'),
    task('d', 'needs_action'),
    task('e', 'overdue'),
  ];
  const c = computeCompliance(tasks);
  // One due count for Today progress, Start button and Due Checks list.
  assert.equal(c.remaining, 3);
  assert.equal(dueTodayTasks(tasks).length, c.remaining);
  assert.equal(c.completed + c.remaining, c.total);
  assert.equal(c.overdue, 1);
  assert.ok(isDueTask(task('x', 'overdue')));
  assert.ok(!isDueTask(task('y', 'completed')));
});

test('all done / empty compliance remaining is zero', () => {
  assert.equal(computeCompliance([task('a', 'completed')]).remaining, 0);
  assert.equal(computeCompliance([]).remaining, 0);
});
