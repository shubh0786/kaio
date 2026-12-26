import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  TOPIC_QUIZZES,
  QUIZ_TOPICS,
  computeWorkReady,
  hasPassedQuiz,
  latestAttemptsByTopic,
  loadQuizAttempts,
  quizForTopic,
  saveQuizAttempt,
  scoreQuiz,
  type QuizAttempt,
} from '../src/lib/trainingQuizzes';
import { installLocalStorageStub } from './localStorageStub';

beforeEach(() => {
  installLocalStorageStub();
});

test('every TFCP topic has a 3-question quiz with valid answers', () => {
  assert.equal(TOPIC_QUIZZES.length, 13);
  assert.equal(new Set(QUIZ_TOPICS).size, 13);
  for (const quiz of TOPIC_QUIZZES) {
    assert.equal(quiz.questions.length, 3, quiz.topic);
    for (const question of quiz.questions) {
      assert.ok(question.options.length >= 3);
      assert.ok(question.answerIndex >= 0 && question.answerIndex < question.options.length);
      assert.ok(question.explanation.length > 0);
    }
  }
});

test('scoreQuiz passes at 2 of 3 and fails below', () => {
  const topic = QUIZ_TOPICS[0];
  const quiz = quizForTopic(topic)!;
  const right = quiz.questions.map((q) => q.answerIndex);
  const wrong = quiz.questions.map((q) => (q.answerIndex + 1) % q.options.length);
  assert.deepEqual(scoreQuiz(topic, right), {
    correct: 3, total: 3, passed: true, perQuestion: [true, true, true],
  });
  assert.equal(scoreQuiz(topic, [right[0], right[1], wrong[2]])?.passed, true);
  assert.equal(scoreQuiz(topic, [right[0], wrong[1], wrong[2]])?.passed, false);
  assert.equal(scoreQuiz(topic, [null, null, null])?.correct, 0);
  assert.equal(scoreQuiz('Not a topic', right), null);
});

const attempt = (overrides: Partial<QuizAttempt> = {}): QuizAttempt => ({
  id: 'a1',
  staffId: 's1',
  staffName: 'Aroha',
  topic: QUIZ_TOPICS[0],
  date: '2026-12-26',
  correct: 3,
  total: 3,
  passed: true,
  ...overrides,
});

test('attempts persist under the quiz key and reload', () => {
  saveQuizAttempt(attempt());
  saveQuizAttempt(attempt({ id: 'a2', passed: false, correct: 1, topic: QUIZ_TOPICS[1] }));
  const loaded = loadQuizAttempts();
  assert.equal(loaded.length, 2);
  assert.equal(loaded[0].id, 'a2'); // newest first
  assert.equal(hasPassedQuiz(loaded, 's1', QUIZ_TOPICS[0]), true);
  assert.equal(hasPassedQuiz(loaded, 's1', QUIZ_TOPICS[1]), false);
  assert.equal(latestAttemptsByTopic(loaded, 's1').size, 2);
});

test('corrupt stored attempts load as empty', () => {
  localStorage.setItem('kaio-quiz-records-v1', '{"nope":true}');
  assert.deepEqual(loadQuizAttempts(), []);
});

test('Work Ready averages competent topics across staff', () => {
  const staff = [
    { id: 's1', name: 'Aroha' },
    { id: 's2', name: 'Ben' },
  ];
  const training = QUIZ_TOPICS.map((topic) => ({
    staffId: 's1', topic, competent: true,
  }));
  const attempts = [attempt({ staffId: 's2', staffName: 'Ben' })];
  const ready = computeWorkReady(staff, training, attempts);
  assert.equal(ready.perStaff[0].percent, 100);
  assert.equal(ready.perStaff[1].competentTopics, 1);
  assert.equal(ready.perStaff[1].missingTopics.length, 12);
  assert.equal(ready.percent, Math.round((100 + Math.round(100 / 13)) / 2));
});

test('Work Ready ignores failed quizzes, non-competent and custom topics', () => {
  const ready = computeWorkReady(
    [{ id: 's1', name: 'Aroha' }],
    [
      { staffId: 's1', topic: QUIZ_TOPICS[0], competent: false },
      { staffId: 's1', topic: 'My custom topic', competent: true },
    ],
    [attempt({ passed: false, correct: 0 })],
  );
  assert.equal(ready.percent, 0);
  assert.equal(computeWorkReady([], [], []).percent, 0);
});
