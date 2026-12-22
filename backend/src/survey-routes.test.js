import test from 'node:test';
import assert from 'node:assert/strict';
import { isGoogleReviewUrl, isHomepageSurveyEligible, validateSurveyAnswers, validateSurveyPayload } from './survey-routes.js';

function choiceQuestion(required = true) {
  return {
    id: 1,
    title: 'What did you like?',
    type: 'MULTIPLE_CHOICE',
    required,
    allow_other: true,
    options: ['Coffee', 'Ambience']
  };
}

test('required multiple choice questions reject an empty selection', () => {
  const result = validateSurveyAnswers([choiceQuestion()], { 1: { selected: [], other: '' } });
  assert.match(result.error, /Answer/);
});

test('optional empty multiple choice answers are omitted from saved answers', () => {
  const result = validateSurveyAnswers([choiceQuestion(false)], { 1: { selected: [], other: '' } });
  assert.deepEqual(result.answers, {});
});

test('multiple choice accepts a custom Other answer and rejects duplicate selections', () => {
  const question = choiceQuestion();
  const otherAnswer = validateSurveyAnswers([question], { 1: { selected: [], other: 'Tea' } });
  assert.deepEqual(otherAnswer.answers['1'], { selected: [], other: 'Tea' });
  const duplicateAnswer = validateSurveyAnswers([question], { 1: { selected: ['Coffee', 'Coffee'], other: '' } });
  assert.match(duplicateAnswer.error, /Choose valid options/);
});

test('publishing validates questions and prevents reused saved question IDs', () => {
  const base = {
    title: 'Visit feedback',
    status: 'PUBLISHED',
    questions: [
      { ...choiceQuestion(), id: 12 },
      { ...choiceQuestion(), id: 12, title: 'Second question' }
    ]
  };
  assert.equal(validateSurveyPayload(base, true).error, 'A question cannot appear more than once');
  assert.equal(validateSurveyPayload({ ...base, questions: [] }, true).error, 'Add at least one question before publishing');
});

test('Google Review URLs must use an approved Google host and path', () => {
  assert.equal(isGoogleReviewUrl('https://g.page/r/cafe/review'), true);
  assert.equal(isGoogleReviewUrl('https://www.google.com/maps/place/cafe'), true);
  assert.equal(isGoogleReviewUrl('https://www.google.com/maps.evil.test/review'), false);
  assert.equal(isGoogleReviewUrl('http://g.page/r/cafe/review'), false);
});

test('homepage surveys must be published and within their active date range', () => {
  const now = new Date('2026-06-08T12:00:00').getTime();
  assert.equal(isHomepageSurveyEligible({
    status: 'PUBLISHED',
    starts_on: '2026-06-08',
    ends_on: '2026-06-08'
  }, now), true);
  assert.equal(isHomepageSurveyEligible({ status: 'PAUSED' }, now), false);
  assert.equal(isHomepageSurveyEligible({
    status: 'PUBLISHED',
    ends_on: '2026-06-07'
  }, now), false);
  assert.equal(isHomepageSurveyEligible({
    status: 'PUBLISHED',
    starts_on: '2026-06-09'
  }, now), false);
});
