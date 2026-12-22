import crypto from 'node:crypto';
import QRCode from 'qrcode';
import rateLimit from 'express-rate-limit';

const QUESTION_TYPES = new Set([
  'STAR_RATING_5', 'STAR_RATING_10', 'EMOJI_RATING', 'SHORT_TEXT',
  'LONG_TEXT', 'SINGLE_CHOICE', 'MULTIPLE_CHOICE', 'YES_NO',
  'DROPDOWN', 'NUMBER', 'RECOMMENDATION'
]);
const CHOICE_TYPES = new Set(['SINGLE_CHOICE', 'MULTIPLE_CHOICE', 'DROPDOWN']);
const SURVEY_STATUSES = new Set(['DRAFT', 'PUBLISHED', 'PAUSED', 'COMPLETED', 'ARCHIVED']);
export function isGoogleReviewUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:') return false;
    return url.hostname === 'g.page'
      || url.hostname === 'maps.app.goo.gl'
      || url.hostname === 'search.google.com' && url.pathname.startsWith('/local/writereview')
      || url.hostname === 'www.google.com' && (url.pathname === '/maps' || url.pathname.startsWith('/maps/'));
  } catch {
    return false;
  }
}
const BOOLEAN_SETTING_KEYS = [
  'feedback_enabled', 'google_review_enabled', 'after_order_acceptance', 'after_order_delivery',
  'after_final_bill', 'after_session_closure', 'through_table_qr', 'through_direct_link'
];

const parseJson = value => typeof value === 'string' ? JSON.parse(value) : value;
const nullableDate = value => value ? String(value).slice(0, 10) : '';
const surveyStatus = value => String(value || 'DRAFT').toUpperCase();
const csvCell = value => {
  const text = String(value ?? '');
  const safe = /^[\u0000-\u0020]*[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
};

function validateQuestion(question, index, publish) {
  if (!question || typeof question !== 'object' || Array.isArray(question)) return `Question ${index + 1} is invalid`;
  const title = String(question.title || '').trim();
  if (title.length > 300 || publish && !title) return `Question ${index + 1} needs a title under 300 characters`;
  if (String(question.description || '').length > 1000) return `Question ${index + 1} description is too long`;
  if (!QUESTION_TYPES.has(question.type)) return `Question ${index + 1} has an unsupported answer type`;
  if (typeof question.required !== 'boolean') return `Question ${index + 1} required setting must be true or false`;
  if (typeof question.allow_other !== 'boolean') return `Question ${index + 1} Other setting must be true or false`;
  if (!Array.isArray(question.options)) return `Question ${index + 1} options must be a list`;
  if (question.options.length > 50) return `Question ${index + 1} can have at most 50 options`;
  if (question.options.some(option => typeof option !== 'string' || option.trim().length > 200)) return `Question ${index + 1} has an invalid answer option`;
  const options = question.options.map(option => option.trim()).filter(Boolean);
  if (publish && CHOICE_TYPES.has(question.type) && options.length < 2) return `Question ${index + 1} needs at least two answer options`;
  if (new Set(options.map(option => option.toLowerCase())).size !== options.length) return `Question ${index + 1} has duplicate answer options`;
  return null;
}

export function validateSurveyPayload(input, publish) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { error: 'Survey details are required' };
  const title = String(input.title || '').trim();
  const description = String(input.description || '');
  const welcomeMessage = String(input.welcome_message || '');
  const thankYouMessage = String(input.thank_you_message || '');
  const logoUrl = String(input.logo_url || '').trim();
  const status = surveyStatus(input.status);
  const theme = String(input.background_theme || 'mint');
  const primaryColor = String(input.primary_color || '#08764f');
  const submitText = String(input.submit_button_text || 'Submit Feedback').trim();
  const questions = input.questions;

  if (!title || title.length > 180) return { error: 'Survey title is required and must be under 180 characters' };
  if (description.length > 1000 || welcomeMessage.length > 500 || thankYouMessage.length > 500) return { error: 'Survey text exceeds its allowed length' };
  if (logoUrl.length > 500 || logoUrl && !/^(https?:\/\/|\/uploads\/)/i.test(logoUrl)) return { error: 'Survey logo must be an HTTPS URL or cafe upload path' };
  if (!['mint', 'cream', 'forest', 'rose'].includes(theme)) return { error: 'Choose a valid survey background theme' };
  if (!/^#[0-9a-f]{6}$/i.test(primaryColor)) return { error: 'Enter a valid primary color' };
  if (!submitText || submitText.length > 60) return { error: 'Submit button text is required and must be under 60 characters' };
  if (!SURVEY_STATUSES.has(status)) return { error: 'Choose a valid survey status' };
  if (!Array.isArray(questions) || questions.length > 100) return { error: 'A survey can contain up to 100 questions' };
  if (publish && questions.length === 0) return { error: 'Add at least one question before publishing' };
  const existingQuestionIds = questions.map(question => Number(question?.id)).filter(id => Number.isSafeInteger(id) && id > 0);
  if (new Set(existingQuestionIds).size !== existingQuestionIds.length) return { error: 'A question cannot appear more than once' };
  for (const [index, question] of questions.entries()) {
    const questionError = validateQuestion(question, index, publish);
    if (questionError) return { error: questionError };
  }
  const startDate = input.starts_on ? String(input.starts_on).slice(0, 10) : '';
  const endDate = input.ends_on ? String(input.ends_on).slice(0, 10) : '';
  if (startDate && Number.isNaN(Date.parse(`${startDate}T00:00:00Z`))) return { error: 'Enter a valid survey start date' };
  if (endDate && Number.isNaN(Date.parse(`${endDate}T00:00:00Z`))) return { error: 'Enter a valid survey end date' };
  if (startDate && endDate && endDate < startDate) return { error: 'Survey end date must be on or after the start date' };
  return {
    value: {
      title, description, welcome_message: welcomeMessage, thank_you_message: thankYouMessage,
      logo_url: logoUrl || null, starts_on: startDate, ends_on: endDate, status,
      background_theme: theme, primary_color: primaryColor, submit_button_text: submitText, questions
    }
  };
}

export function validateSurveyAnswers(questions, answers) {
  if (!answers || typeof answers !== 'object' || Array.isArray(answers)) return { error: 'Survey answers must be an object' };
  const ids = new Set(questions.map(question => String(question.id)));
  if (Object.keys(answers).some(id => !ids.has(id))) return { error: 'Survey contains an unknown question' };
  const normalized = {};
  for (const question of questions) {
    const id = String(question.id);
    const value = answers[id];
    const emptyMultipleChoice = question.type === 'MULTIPLE_CHOICE'
      && (Array.isArray(value) ? value.length === 0 : value && Array.isArray(value.selected)
        && value.selected.length === 0 && !String(value.other || '').trim());
    const missing = value === undefined || value === null || value === ''
      || Array.isArray(value) && value.length === 0
      || typeof value === 'string' && !value.trim()
      || emptyMultipleChoice;
    if (missing) {
      if (question.required) return { error: `Answer “${question.title}” to continue` };
      continue;
    }
    if (question.type === 'STAR_RATING_5' || question.type === 'EMOJI_RATING') {
      const rating = Number(value);
      if (!Number.isInteger(rating) || rating < 1 || rating > 5) return { error: `Choose a 1–5 rating for “${question.title}”` };
      normalized[id] = rating;
    } else if (question.type === 'STAR_RATING_10') {
      const rating = Number(value);
      if (!Number.isInteger(rating) || rating < 1 || rating > 10) return { error: `Choose a 1–10 rating for “${question.title}”` };
      normalized[id] = rating;
    } else if (question.type === 'RECOMMENDATION') {
      const rating = Number(value);
      if (!Number.isInteger(rating) || rating < 0 || rating > 10) return { error: `Choose a 0–10 recommendation for “${question.title}”` };
      normalized[id] = rating;
    } else if (question.type === 'SHORT_TEXT' || question.type === 'LONG_TEXT') {
      const maxLength = question.type === 'SHORT_TEXT' ? 200 : 2000;
      if (typeof value !== 'string' || value.trim().length > maxLength) return { error: `Answer “${question.title}” must be at most ${maxLength} characters` };
      normalized[id] = value.trim();
    } else if (question.type === 'SINGLE_CHOICE' || question.type === 'DROPDOWN') {
      if (typeof value !== 'string' || !question.options.includes(value) && !(question.allow_other && value.startsWith('OTHER:') && value.slice(6).trim())) {
        return { error: `Choose a valid option for “${question.title}”` };
      }
      normalized[id] = value;
    } else if (question.type === 'MULTIPLE_CHOICE') {
      const selected = Array.isArray(value) ? value : value?.selected;
      const other = Array.isArray(value) ? '' : String(value?.other || '').trim();
      if (!Array.isArray(selected) || new Set(selected).size !== selected.length
          || selected.some(option => !question.options.includes(option))
          || other && !question.allow_other
          || question.required && selected.length === 0 && !other) {
        return { error: `Choose valid options for “${question.title}”` };
      }
      normalized[id] = { selected, ...(other ? { other } : {}) };
    } else if (question.type === 'YES_NO') {
      if (!['YES', 'NO'].includes(String(value).toUpperCase())) return { error: `Choose Yes or No for “${question.title}”` };
      normalized[id] = String(value).toUpperCase();
    } else if (question.type === 'NUMBER') {
      const number = Number(value);
      if (!Number.isFinite(number) || String(value).length > 40) return { error: `Enter a valid number for “${question.title}”` };
      normalized[id] = number;
    }
  }
  return { answers: normalized };
}

function surveyColumns(cafeId) {
  return `SELECT s.*,
    (SELECT COUNT(*) FROM survey_responses r WHERE r.survey_id=s.id) AS response_count,
    (SELECT AVG(r.overall_rating) FROM survey_responses r WHERE r.survey_id=s.id) AS average_rating
    FROM surveys s WHERE s.cafe_id=${Number(cafeId)}`;
}

async function loadSurvey(executor, surveyId, cafeId) {
  const [surveys] = await executor.query(`${surveyColumns(cafeId)} AND s.id=? LIMIT 1`, [surveyId]);
  if (!surveys.length) return null;
  const survey = surveys[0];
  const [questions] = await executor.query(
    'SELECT id,survey_id,question_order,title,description,question_type,is_required,allow_other FROM survey_questions WHERE survey_id=? ORDER BY question_order,id',
    [survey.id]
  );
  const questionIds = questions.map(question => Number(question.id));
  const optionsByQuestion = new Map();
  if (questionIds.length) {
    const [options] = await executor.query(
      `SELECT question_id,option_text FROM survey_question_options WHERE question_id IN (${questionIds.map(() => '?').join(',')}) ORDER BY question_id,option_order,id`,
      questionIds
    );
    for (const option of options) {
      const values = optionsByQuestion.get(Number(option.question_id)) || [];
      values.push(option.option_text);
      optionsByQuestion.set(Number(option.question_id), values);
    }
  }
  return {
    ...survey,
    id: Number(survey.id),
    cafe_id: Number(survey.cafe_id),
    response_count: Number(survey.response_count || 0),
    average_rating: survey.average_rating == null ? null : Number(Number(survey.average_rating).toFixed(1)),
    starts_on: nullableDate(survey.starts_on),
    ends_on: nullableDate(survey.ends_on),
    questions: questions.map(question => ({
      id: Number(question.id),
      title: question.title,
      description: question.description,
      type: question.question_type,
      required: Boolean(question.is_required),
      allow_other: Boolean(question.allow_other),
      options: optionsByQuestion.get(Number(question.id)) || []
    }))
  };
}

async function insertSurveyQuestions(conn, surveyId, questions, currentQuestions = []) {
  const currentIds = new Set(currentQuestions.map(question => Number(question.id)));
  const retainedIds = new Set();
  for (const [index, question] of questions.entries()) {
    const title = String(question.title || '').trim();
    const description = String(question.description || '').trim();
    const existingId = Number(question.id);
    let questionId;
    if (Number.isSafeInteger(existingId) && existingId > 0) {
      if (!currentIds.has(existingId)) throw Object.assign(new Error('A question does not belong to this survey'), { status: 400 });
      await conn.query(
        'UPDATE survey_questions SET question_order=?,title=?,description=?,question_type=?,is_required=?,allow_other=? WHERE id=? AND survey_id=?',
        [index + 1, title, description, question.type, question.required, question.allow_other, existingId, surveyId]
      );
      questionId = existingId;
      retainedIds.add(existingId);
    } else {
      const [inserted] = await conn.query(
        'INSERT INTO survey_questions(survey_id,question_order,title,description,question_type,is_required,allow_other) VALUES(?,?,?,?,?,?,?)',
        [surveyId, index + 1, title, description, question.type, question.required, question.allow_other]
      );
      questionId = Number(inserted.insertId);
    }
    await conn.query('DELETE FROM survey_question_options WHERE question_id=?', [questionId]);
    for (const [optionOrder, option] of question.options.map(value => String(value).trim()).filter(Boolean).entries()) {
      await conn.query(
        'INSERT INTO survey_question_options(question_id,option_order,option_text) VALUES(?,?,?)',
        [questionId, optionOrder + 1, option]
      );
    }
  }
  const removedIds = [...currentIds].filter(id => !retainedIds.has(id));
  if (removedIds.length) {
    await conn.query(`DELETE FROM survey_questions WHERE survey_id=? AND id IN (${removedIds.map(() => '?').join(',')})`, [surveyId, ...removedIds]);
  }
}

async function saveSurvey(conn, { surveyId, cafeId, actorId, payload }) {
  const publish = surveyStatus(payload.status) === 'PUBLISHED';
  const validation = validateSurveyPayload(payload, publish);
  if (validation.error) throw Object.assign(new Error(validation.error), { status: 400 });
  const survey = validation.value;
  if (surveyId) {
    const [existing] = await conn.query('SELECT id,status,published_at FROM surveys WHERE id=? AND cafe_id=? FOR UPDATE', [surveyId, cafeId]);
    if (!existing.length) throw Object.assign(new Error('Survey not found'), { status: 404 });
    const oldQuestions = await conn.query('SELECT id FROM survey_questions WHERE survey_id=?', [surveyId]).then(result => result[0]);
    await conn.query(
      `UPDATE surveys SET title=?,description=?,welcome_message=?,thank_you_message=?,logo_url=?,starts_on=?,ends_on=?,
       status=?,background_theme=?,primary_color=?,submit_button_text=?,
       published_at=IF(?='PUBLISHED',COALESCE(published_at,NOW()),published_at)
       WHERE id=? AND cafe_id=?`,
      [
        survey.title, survey.description, survey.welcome_message, survey.thank_you_message, survey.logo_url,
        survey.starts_on ? `${survey.starts_on} 00:00:00` : null,
        survey.ends_on ? `${survey.ends_on} 23:59:59` : null,
        survey.status, survey.background_theme, survey.primary_color, survey.submit_button_text,
        survey.status, surveyId, cafeId
      ]
    );
    await insertSurveyQuestions(conn, surveyId, survey.questions, oldQuestions);
    return surveyId;
  }
  const publicToken = crypto.randomUUID();
  const [inserted] = await conn.query(
    `INSERT INTO surveys(cafe_id,public_token,title,description,welcome_message,thank_you_message,logo_url,starts_on,ends_on,
     status,background_theme,primary_color,submit_button_text,created_by,published_at)
     VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,IF(?='PUBLISHED',NOW(),NULL))`,
    [
      cafeId, publicToken, survey.title, survey.description, survey.welcome_message, survey.thank_you_message,
      survey.logo_url, survey.starts_on ? `${survey.starts_on} 00:00:00` : null,
      survey.ends_on ? `${survey.ends_on} 23:59:59` : null, survey.status, survey.background_theme,
      survey.primary_color, survey.submit_button_text, actorId, survey.status
    ]
  );
  const newId = Number(inserted.insertId);
  await insertSurveyQuestions(conn, newId, survey.questions);
  return newId;
}

function normalizeSurveySetting(row, legacyUrl = '') {
  return {
    cafe_id: Number(row.cafe_id),
    feedback_mode: row.feedback_mode,
    feedback_enabled: Boolean(row.feedback_enabled),
    selected_survey_id: row.selected_survey_id == null ? null : Number(row.selected_survey_id),
    google_review_enabled: Boolean(row.google_review_enabled),
    google_review_url: row.google_review_url || legacyUrl,
    invitation_text: row.invitation_text,
    after_order_acceptance: Boolean(row.after_order_acceptance),
    after_order_delivery: Boolean(row.after_order_delivery),
    after_final_bill: Boolean(row.after_final_bill),
    after_session_closure: Boolean(row.after_session_closure),
    through_table_qr: Boolean(row.through_table_qr),
    through_direct_link: Boolean(row.through_direct_link)
  };
}

async function loadSettings(executor, cafeId) {
  const [rows] = await executor.query('SELECT * FROM survey_settings WHERE cafe_id=? LIMIT 1', [cafeId]);
  let legacyUrl = '';
  if (cafeId === 1 && (!rows.length || !rows[0].google_review_url)) {
    const [legacy] = await executor.query("SELECT setting_value FROM cafe_settings WHERE setting_key='google_review_url'");
    legacyUrl = legacy[0]?.setting_value || '';
  }
  if (!rows.length) {
    return {
      cafe_id: cafeId, feedback_mode: 'GOOGLE_REVIEW', feedback_enabled: true,
      selected_survey_id: null, google_review_enabled: true, google_review_url: legacyUrl,
      invitation_text: 'We appreciate you choosing The Elevene 11 Cafe.',
      after_order_acceptance: true,
      after_order_delivery: false, after_final_bill: false, after_session_closure: true,
      through_table_qr: false, through_direct_link: true
    };
  }
  return normalizeSurveySetting(rows[0], legacyUrl);
}

function surveyIsInDateRange(survey, now = Date.now()) {
  return (!survey.starts_on || new Date(`${nullableDate(survey.starts_on)}T00:00:00`).getTime() <= now)
    && (!survey.ends_on || new Date(`${nullableDate(survey.ends_on)}T23:59:59`).getTime() >= now);
}

export function isHomepageSurveyEligible(survey, now = Date.now()) {
  return Boolean(survey && survey.status === 'PUBLISHED' && surveyIsInDateRange(survey, now));
}

function serializeAnswer(row) {
  return {
    id: Number(row.id),
    question_id: row.question_id == null ? null : Number(row.question_id),
    question_title: row.question_title,
    question_type: row.question_type,
    answer: parseJson(row.answer_json)
  };
}

async function loadResponseAnswers(executor, responseIds) {
  if (!responseIds.length) return new Map();
  const [rows] = await executor.query(
    `SELECT id,response_id,question_id,question_title,question_type,answer_json
     FROM survey_answers WHERE response_id IN (${responseIds.map(() => '?').join(',')}) ORDER BY id`,
    responseIds
  );
  const result = new Map();
  for (const row of rows) {
    const list = result.get(Number(row.response_id)) || [];
    list.push(serializeAnswer(row));
    result.set(Number(row.response_id), list);
  }
  return result;
}

async function feedbackContext(executor, { token, sessionCode, clientToken, trigger, orderId }) {
  if (!/^[0-9a-f-]{36}$/i.test(String(sessionCode || '')) || !/^[0-9a-f-]{36}$/i.test(String(clientToken || ''))) {
    return { error: 'A valid customer session is required', status: 400 };
  }
  const [rows] = await executor.query(
    `SELECT s.id,s.status,s.final_bill_requested_at,s.table_id,t.cafe_id
     FROM customer_sessions s JOIN cafe_tables t ON t.id=s.table_id
     WHERE s.session_code=? AND t.qr_token=? LIMIT 1`,
    [sessionCode, token]
  );
  if (!rows.length) return { error: 'Customer session not found', status: 404 };
  const session = rows[0];
  const [clients] = await executor.query(
    'SELECT id FROM session_ordering_clients WHERE session_id=? AND client_token=? LIMIT 1',
    [session.id, clientToken]
  );
  if (!clients.length) return { error: 'This device did not place an order in the session', status: 403 };
  const settings = await loadSettings(executor, Number(session.cafe_id));
  if (!settings.feedback_enabled && trigger !== 'AFTER_ORDER_ACCEPTANCE') return { error: 'Feedback collection is disabled', status: 409 };
  if (trigger === 'AFTER_SESSION_CLOSURE') {
    if (!settings.after_session_closure || session.status !== 'CLOSED') return { error: 'Session closure feedback is not available', status: 409 };
  } else if (trigger === 'AFTER_FINAL_BILL') {
    if (!settings.after_final_bill || !session.final_bill_requested_at) return { error: 'Final bill feedback is not available', status: 409 };
  } else if (trigger === 'AFTER_ORDER_ACCEPTANCE') {
    const acceptedOrderId = Number(orderId);
    if (!Number.isSafeInteger(acceptedOrderId) || acceptedOrderId < 1) {
      return { error: 'Order acceptance feedback is not available', status: 409 };
    }
    const [orders] = await executor.query(
      `SELECT o.id,e.feedback_status,e.feedback_config FROM orders o
       JOIN customer_order_experiences e ON e.order_id=o.id AND e.session_id=o.session_id
       WHERE o.id=? AND o.session_id=? AND o.status IN ('ACCEPTED','PREPARING','READY','SERVED')
         AND e.feedback_status IN ('OPENED','COMPLETED') AND e.feedback_config IS NOT NULL
       LIMIT 1`,
      [acceptedOrderId, session.id]
    );
    if (!orders.length) return { error: 'Order acceptance feedback is not available', status: 409 };
    session.order_feedback_status = orders[0].feedback_status;
    session.order_feedback_config = parseJson(orders[0].feedback_config);
    session.order_feedback_id = acceptedOrderId;
  } else if (trigger === 'AFTER_ORDER_DELIVERY') {
    if (!settings.after_order_delivery || !orderId) return { error: 'Order delivery feedback is not available', status: 409 };
    const [orders] = await executor.query(
      "SELECT id FROM orders WHERE id=? AND session_id=? AND status='SERVED' LIMIT 1",
      [orderId, session.id]
    );
    if (!orders.length) return { error: 'Feedback is available after this order is delivered', status: 409 };
  } else {
    return { error: 'Choose a valid feedback trigger', status: 400 };
  }
  return { session, settings };
}

async function selectedPublicSurvey(executor, settings, cafeId) {
  if (settings.feedback_mode !== 'CUSTOM_SURVEY' || !settings.selected_survey_id) return null;
  const survey = await loadSurvey(executor, settings.selected_survey_id, cafeId);
  if (!survey || survey.status !== 'PUBLISHED' || !surveyIsInDateRange(survey)) return null;
  return survey;
}

function settingsForOrderFeedback(context, trigger) {
  const config = context.session.order_feedback_config;
  if (trigger !== 'AFTER_ORDER_ACCEPTANCE' || !config) return context.settings;
  return {
    ...context.settings,
    feedback_enabled: true,
    feedback_mode: config.mode,
    selected_survey_id: config.survey_id || null,
    google_review_enabled: Boolean(config.google_review_url),
    google_review_url: config.google_review_url || '',
    invitation_text: config.invitation_text || ''
  };
}

async function lockHomepageSettings(connection, cafeId) {
  await connection.query('INSERT IGNORE INTO survey_settings(cafe_id) VALUES(?)', [cafeId]);
  const [[settings]] = await connection.query(
    'SELECT * FROM survey_settings WHERE cafe_id=? FOR UPDATE',
    [cafeId]
  );
  return settings;
}

async function clearHomepageSurvey(connection, cafeId) {
  await connection.query(
    `UPDATE survey_settings SET homepage_feedback_type='GOOGLE_REVIEW',homepage_survey_id=NULL,
     homepage_published_at=NULL,homepage_published_by=NULL WHERE cafe_id=?`,
    [cafeId]
  );
}

async function clearHomepageSurveyIfIneligible(connection, cafeId, surveyId) {
  const [[settings]] = await connection.query(
    'SELECT homepage_feedback_type,homepage_survey_id FROM survey_settings WHERE cafe_id=? FOR UPDATE',
    [cafeId]
  );
  if (settings?.homepage_feedback_type !== 'SURVEY'
      || Number(settings.homepage_survey_id) !== Number(surveyId)) return;
  const survey = await loadSurvey(connection, surveyId, cafeId);
  if (!isHomepageSurveyEligible(survey)) await clearHomepageSurvey(connection, cafeId);
}

async function loadHomepageFeedbackState(connection, cafeId, settings) {
  const checkoutSettings = await loadSettings(connection, cafeId);
  if (settings.homepage_feedback_type === 'SURVEY') {
    const survey = settings.homepage_survey_id
      ? await loadSurvey(connection, settings.homepage_survey_id, cafeId)
      : null;
    if (isHomepageSurveyEligible(survey)) {
      return {
        homepage_feedback_type: 'SURVEY',
        homepage_survey_id: Number(survey.id),
        homepage_published_at: settings.homepage_published_at,
        homepage_published_by: settings.homepage_published_by == null ? null : Number(settings.homepage_published_by),
        google_review_url: checkoutSettings.google_review_url,
        survey
      };
    }
    await clearHomepageSurvey(connection, cafeId);
  }
  return {
    homepage_feedback_type: 'GOOGLE_REVIEW',
    homepage_survey_id: null,
    homepage_published_at: null,
    homepage_published_by: null,
    google_review_url: checkoutSettings.google_review_url,
    survey: null
  };
}

export function registerSurveyRoutes(app, pool, { staff, admin, customerCafeId, publicBaseUrl = 'http://localhost:5173' }) {
  const submitLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false });

  app.get('/api/surveys/dashboard', ...staff, async (req, res) => {
    const cafeId = customerCafeId(req.user);
    const days = Number(req.query.days || 30);
    const surveyId = req.query.survey_id ? Number(req.query.survey_id) : null;
    if (!Number.isSafeInteger(cafeId) || cafeId < 1) return res.status(403).json({ error: 'Cafe access is not configured for this account' });
    if (!Number.isInteger(days) || days < 1 || days > 365) return res.status(400).json({ error: 'Choose a period from 1 to 365 days' });
    if (surveyId !== null && (!Number.isSafeInteger(surveyId) || surveyId < 1)) return res.status(400).json({ error: 'Choose a valid survey' });
    try {
      const [surveyRows] = await pool.query(
        `SELECT status,COUNT(*) survey_count FROM surveys WHERE cafe_id=? GROUP BY status`,
        [cafeId]
      );
      const [summaryRows] = await pool.query(
        `SELECT COUNT(*) total_responses,AVG(overall_rating) average_rating,
         SUM(overall_rating>=4) positive, SUM(overall_rating<=2) negative
         FROM survey_responses WHERE cafe_id=? AND submitted_at>=DATE_SUB(NOW(),INTERVAL ${days} DAY)
         ${surveyId ? 'AND survey_id=?' : ''}`,
        surveyId ? [cafeId, surveyId] : [cafeId]
      );
      const [clickRows] = await pool.query(
        `SELECT COUNT(*) google_review_clicks FROM google_review_clicks
         WHERE cafe_id=? AND clicked_at>=DATE_SUB(NOW(),INTERVAL ${days} DAY)`,
        [cafeId]
      );
      const [recent] = await pool.query(
        `SELECT r.id,r.survey_id,r.session_id,r.table_id,r.order_id,r.overall_rating,r.submitted_at,
         s.title survey_title,t.table_name
         FROM survey_responses r JOIN surveys s ON s.id=r.survey_id
         LEFT JOIN cafe_tables t ON t.id=r.table_id
         WHERE r.cafe_id=? AND r.submitted_at>=DATE_SUB(NOW(),INTERVAL ${days} DAY)
         ${surveyId ? 'AND r.survey_id=?' : ''}
         ORDER BY r.submitted_at DESC LIMIT 8`,
        surveyId ? [cafeId, surveyId] : [cafeId]
      );
      const statuses = Object.fromEntries(surveyRows.map(row => [row.status, Number(row.survey_count)]));
      const totalResponses = Number(summaryRows[0].total_responses || 0);
      const ratings = await pool.query(
        `SELECT overall_rating,COUNT(*) count FROM survey_responses
         WHERE cafe_id=? AND overall_rating IS NOT NULL AND submitted_at>=DATE_SUB(NOW(),INTERVAL ${days} DAY)
         ${surveyId ? 'AND survey_id=?' : ''}
         GROUP BY overall_rating ORDER BY overall_rating`,
        surveyId ? [cafeId, surveyId] : [cafeId]
      );
      const [distribution] = ratings;
      res.json({
        total_surveys: Object.values(statuses).reduce((total, count) => total + count, 0),
        published_surveys: statuses.PUBLISHED || 0,
        draft_surveys: statuses.DRAFT || 0,
        total_responses: totalResponses,
        average_rating: summaryRows[0].average_rating == null ? null : Number(Number(summaryRows[0].average_rating).toFixed(1)),
        positive_percent: totalResponses ? Math.round(Number(summaryRows[0].positive || 0) / totalResponses * 100) : null,
        negative_percent: totalResponses ? Math.round(Number(summaryRows[0].negative || 0) / totalResponses * 100) : null,
        google_review_clicks: Number(clickRows[0].google_review_clicks || 0),
        rating_distribution: distribution.map(row => ({ rating: Number(row.overall_rating), count: Number(row.count) })),
        recent_responses: recent
      });
    } catch (error) {
      console.error('Survey dashboard failed:', error);
      res.status(500).json({ error: 'Could not load survey dashboard' });
    }
  });

  app.get('/api/surveys/:id/qr', ...admin, async (req, res) => {
    const surveyId = Number(req.params.id), cafeId = customerCafeId(req.user);
    if (!Number.isSafeInteger(surveyId) || surveyId < 1) return res.status(400).json({ error: 'Invalid survey ID' });
    const survey = await loadSurvey(pool, surveyId, cafeId);
    if (!survey) return res.status(404).json({ error: 'Survey not found' });
    if (survey.status !== 'PUBLISHED') return res.status(409).json({ error: 'Only published surveys can generate a QR code' });
    const url = `${String(publicBaseUrl).replace(/\/+$/, '')}/survey/${survey.public_token}?source=qr`;
    res.json({ url, qr: await QRCode.toDataURL(url, { width: 420, margin: 2 }) });
  });

  app.get('/api/surveys', ...staff, async (req, res) => {
    const cafeId = customerCafeId(req.user);
    const status = String(req.query.status || '').toUpperCase();
    if (!Number.isSafeInteger(cafeId) || cafeId < 1) return res.status(403).json({ error: 'Cafe access is not configured for this account' });
    if (status && !SURVEY_STATUSES.has(status)) return res.status(400).json({ error: 'Choose a valid survey status' });
    try {
      const [rows] = await pool.query(
        `${surveyColumns(cafeId)} ${status ? 'AND s.status=?' : ''} ORDER BY s.updated_at DESC LIMIT 500`,
        status ? [status] : []
      );
      res.json(rows.map(row => ({
        ...row,
        id: Number(row.id),
        cafe_id: Number(row.cafe_id),
        response_count: Number(row.response_count || 0),
        average_rating: row.average_rating == null ? null : Number(Number(row.average_rating).toFixed(1)),
        starts_on: nullableDate(row.starts_on),
        ends_on: nullableDate(row.ends_on)
      })));
    } catch (error) {
      console.error('Survey list failed:', error);
      res.status(500).json({ error: 'Could not load surveys' });
    }
  });

  app.post('/api/surveys', ...admin, async (req, res) => {
    const cafeId = customerCafeId(req.user);
    if (!Number.isSafeInteger(cafeId) || cafeId < 1) return res.status(403).json({ error: 'Cafe access is not configured for this account' });
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const id = await saveSurvey(conn, { cafeId, actorId: req.user.id, payload: req.body });
      await conn.commit();
      res.status(201).json(await loadSurvey(pool, id, cafeId));
    } catch (error) {
      try { await conn.rollback(); } catch (rollbackError) { console.error('Survey creation rollback failed:', rollbackError); }
      res.status(error.status || 500).json({ error: error.status ? error.message : 'Could not create survey' });
    } finally { conn.release(); }
  });

  app.get('/api/surveys/:id', ...staff, async (req, res) => {
    const id = Number(req.params.id), cafeId = customerCafeId(req.user);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid survey ID' });
    try {
      const survey = await loadSurvey(pool, id, cafeId);
      if (!survey) return res.status(404).json({ error: 'Survey not found' });
      res.json(survey);
    } catch (error) {
      console.error('Survey lookup failed:', error);
      res.status(500).json({ error: 'Could not load survey' });
    }
  });

  app.put('/api/surveys/:id', ...admin, async (req, res) => {
    const id = Number(req.params.id), cafeId = customerCafeId(req.user);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid survey ID' });
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      await lockHomepageSettings(conn, cafeId);
      await saveSurvey(conn, { surveyId: id, cafeId, actorId: req.user.id, payload: req.body });
      await clearHomepageSurveyIfIneligible(conn, cafeId, id);
      await conn.commit();
      res.json(await loadSurvey(pool, id, cafeId));
    } catch (error) {
      try { await conn.rollback(); } catch (rollbackError) { console.error('Survey update rollback failed:', rollbackError); }
      res.status(error.status || 500).json({ error: error.status ? error.message : 'Could not save survey' });
    } finally { conn.release(); }
  });

  app.post('/api/surveys/:id/duplicate', ...admin, async (req, res) => {
    const id = Number(req.params.id), cafeId = customerCafeId(req.user);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid survey ID' });
    const source = await loadSurvey(pool, id, cafeId);
    if (!source) return res.status(404).json({ error: 'Survey not found' });
    const duplicate = {
      ...source, id: undefined, title: `${source.title} (Copy)`, status: 'DRAFT',
      starts_on: '', ends_on: '', questions: source.questions.map(question => ({ ...question, id: undefined }))
    };
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const newId = await saveSurvey(conn, { cafeId, actorId: req.user.id, payload: duplicate });
      await conn.commit();
      res.status(201).json(await loadSurvey(pool, newId, cafeId));
    } catch (error) {
      try { await conn.rollback(); } catch (rollbackError) { console.error('Survey duplicate rollback failed:', rollbackError); }
      res.status(error.status || 500).json({ error: error.status ? error.message : 'Could not duplicate survey' });
    } finally { conn.release(); }
  });

  app.patch('/api/surveys/:id/status', ...admin, async (req, res) => {
    const id = Number(req.params.id), cafeId = customerCafeId(req.user), status = surveyStatus(req.body?.status);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid survey ID' });
    if (!SURVEY_STATUSES.has(status)) return res.status(400).json({ error: 'Choose a valid survey status' });
    const conn = await pool.getConnection();
    let transaction = false;
    try {
      await conn.beginTransaction();
      transaction = true;
      await lockHomepageSettings(conn, cafeId);
      const [[existing]] = await conn.query(
        'SELECT id FROM surveys WHERE id=? AND cafe_id=? FOR UPDATE',
        [id, cafeId]
      );
      if (!existing) {
        await conn.rollback();
        transaction = false;
        return res.status(404).json({ error: 'Survey not found' });
      }
      await conn.query(
        `UPDATE surveys SET status=?,published_at=IF(?='PUBLISHED',COALESCE(published_at,NOW()),published_at)
         WHERE id=? AND cafe_id=?`,
        [status, status, id, cafeId]
      );
      if (status === 'PUBLISHED') {
        const survey = await loadSurvey(conn, id, cafeId);
        const validation = validateSurveyPayload(survey, true);
        if (validation.error) {
          await conn.rollback();
          transaction = false;
          return res.status(400).json({ error: validation.error });
        }
      }
      await clearHomepageSurveyIfIneligible(conn, cafeId, id);
      await conn.commit();
      transaction = false;
      res.json({ ok: true, status });
    } catch (error) {
      if (transaction) {
        try { await conn.rollback(); } catch (rollbackError) { console.error('Survey status rollback failed:', rollbackError); }
      }
      console.error('Survey status update failed:', error);
      res.status(500).json({ error: 'Could not update survey status' });
    } finally { conn.release(); }
  });

  app.get('/api/survey-settings', ...staff, async (req, res) => {
    const cafeId = customerCafeId(req.user);
    if (!Number.isSafeInteger(cafeId) || cafeId < 1) return res.status(403).json({ error: 'Cafe access is not configured for this account' });
    try {
      const [settings, [surveys]] = await Promise.all([
        loadSettings(pool, cafeId),
        pool.query("SELECT id,title,status,public_token FROM surveys WHERE cafe_id=? AND status='PUBLISHED' ORDER BY updated_at DESC", [cafeId])
      ]);
      res.json({ ...settings, published_surveys: surveys.map(survey => ({ ...survey, id: Number(survey.id) })) });
    } catch (error) {
      console.error('Survey selection settings lookup failed:', error);
      res.status(500).json({ error: 'Could not load feedback form settings' });
    }
  });

  app.put('/api/survey-settings', ...admin, async (req, res) => {
    const cafeId = customerCafeId(req.user);
    if (!Number.isSafeInteger(cafeId) || cafeId < 1) return res.status(403).json({ error: 'Cafe access is not configured for this account' });
    const input = req.body || {};
    if (!['GOOGLE_REVIEW', 'CUSTOM_SURVEY'].includes(input.feedback_mode)) return res.status(400).json({ error: 'Choose Google Review Form or Cafe Custom Survey Form' });
    if (BOOLEAN_SETTING_KEYS.some(key => typeof input[key] !== 'boolean')) return res.status(400).json({ error: 'Feedback and trigger settings must be true or false' });
    const googleUrl = String(input.google_review_url || '').trim();
    if (googleUrl.length > 2048 || googleUrl && !isGoogleReviewUrl(googleUrl)) return res.status(400).json({ error: 'Enter a valid Google review link' });
    const invitationText = String(input.invitation_text || '').trim();
    if (invitationText.length > 500) return res.status(400).json({ error: 'Invitation text must be under 500 characters' });
    let selectedSurveyId = input.selected_survey_id == null || input.selected_survey_id === '' ? null : Number(input.selected_survey_id);
    if (selectedSurveyId !== null && (!Number.isSafeInteger(selectedSurveyId) || selectedSurveyId < 1)) return res.status(400).json({ error: 'Choose a valid published survey' });
    if (selectedSurveyId !== null) {
      const [selected] = await pool.query(
        "SELECT id FROM surveys WHERE id=? AND cafe_id=? AND status='PUBLISHED' LIMIT 1",
        [selectedSurveyId, cafeId]
      );
      if (!selected.length) return res.status(400).json({ error: 'The selected custom survey must be published in this cafe' });
    }
    const conn = await pool.getConnection();
    try {
      await conn.query(
        `INSERT INTO survey_settings(cafe_id,feedback_mode,feedback_enabled,selected_survey_id,google_review_enabled,google_review_url,
           invitation_text,after_order_acceptance,after_order_delivery,after_final_bill,after_session_closure,through_table_qr,through_direct_link)
           VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)
         ON DUPLICATE KEY UPDATE feedback_mode=VALUES(feedback_mode),feedback_enabled=VALUES(feedback_enabled),
         selected_survey_id=VALUES(selected_survey_id),google_review_enabled=VALUES(google_review_enabled),
         google_review_url=VALUES(google_review_url),invitation_text=VALUES(invitation_text),
         after_order_acceptance=VALUES(after_order_acceptance),
         after_order_delivery=VALUES(after_order_delivery),after_final_bill=VALUES(after_final_bill),
         after_session_closure=VALUES(after_session_closure),through_table_qr=VALUES(through_table_qr),
         through_direct_link=VALUES(through_direct_link)`,
        [
          cafeId, input.feedback_mode, input.feedback_enabled, selectedSurveyId, input.google_review_enabled,
          googleUrl, invitationText, input.after_order_acceptance, input.after_order_delivery, input.after_final_bill,
          input.after_session_closure, input.through_table_qr, input.through_direct_link
        ]
      );
      if (cafeId === 1) {
        await conn.query(
          "INSERT INTO cafe_settings(setting_key,setting_value) VALUES('google_review_url',?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)",
          [googleUrl]
        );
      }
      res.json({ ok: true });
    } catch (error) {
      console.error('Survey selection settings save failed:', error);
      res.status(500).json({ error: 'Could not save feedback form settings' });
    } finally { conn.release(); }
  });

  app.get('/api/admin/homepage-feedback', ...staff, async (req, res) => {
    const cafeId = customerCafeId(req.user);
    if (!Number.isSafeInteger(cafeId) || cafeId < 1) return res.status(403).json({ error: 'Cafe access is not configured for this account' });
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const settings = await lockHomepageSettings(conn, cafeId);
      const state = await loadHomepageFeedbackState(conn, cafeId, settings);
      await conn.commit();
      res.json(state);
    } catch (error) {
      try { await conn.rollback(); } catch (rollbackError) { console.error('Homepage feedback lookup rollback failed:', rollbackError); }
      console.error('Homepage feedback lookup failed:', error);
      res.status(500).json({ error: 'Could not load homepage feedback settings' });
    } finally { conn.release(); }
  });

  app.put('/api/admin/homepage-feedback', ...admin, async (req, res) => {
    const cafeId = customerCafeId(req.user);
    const surveyId = Number(req.body?.survey_id);
    const replaceCurrent = req.body?.replace_current === true;
    if (!Number.isSafeInteger(cafeId) || cafeId < 1) return res.status(403).json({ error: 'Cafe access is not configured for this account' });
    if (!Number.isSafeInteger(surveyId) || surveyId < 1) return res.status(400).json({ error: 'Choose a valid survey' });
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const settings = await lockHomepageSettings(conn, cafeId);
      const current = await loadHomepageFeedbackState(conn, cafeId, settings);
      const [[surveyRow]] = await conn.query(
        'SELECT id FROM surveys WHERE id=? AND cafe_id=? FOR UPDATE',
        [surveyId, cafeId]
      );
      if (!surveyRow) {
        await conn.rollback();
        return res.status(404).json({ error: 'Survey not found' });
      }
      const survey = await loadSurvey(conn, surveyId, cafeId);
      if (!isHomepageSurveyEligible(survey)) {
        await conn.rollback();
        return res.status(409).json({ error: 'Only published, currently active surveys can be displayed on the homepage' });
      }
      if (current.homepage_feedback_type === 'SURVEY'
          && current.homepage_survey_id !== surveyId && !replaceCurrent) {
        await conn.rollback();
        return res.status(409).json({
          error: 'Another survey is already published in the homepage Google Review section. Confirm replacement to continue.',
          current_survey: current.survey
        });
      }
      await conn.query(
        `UPDATE survey_settings SET homepage_feedback_type='SURVEY',homepage_survey_id=?,
         homepage_published_at=NOW(),homepage_published_by=? WHERE cafe_id=?`,
        [surveyId, req.user.id, cafeId]
      );
      const updatedSettings = await lockHomepageSettings(conn, cafeId);
      const state = await loadHomepageFeedbackState(conn, cafeId, updatedSettings);
      await conn.commit();
      res.json({ ok: true, ...state });
    } catch (error) {
      try { await conn.rollback(); } catch (rollbackError) { console.error('Homepage survey publish rollback failed:', rollbackError); }
      console.error('Homepage survey publish failed:', error);
      res.status(500).json({ error: 'Could not publish the survey on the homepage' });
    } finally { conn.release(); }
  });

  app.delete('/api/admin/homepage-feedback', ...admin, async (req, res) => {
    const cafeId = customerCafeId(req.user);
    if (!Number.isSafeInteger(cafeId) || cafeId < 1) return res.status(403).json({ error: 'Cafe access is not configured for this account' });
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      await lockHomepageSettings(conn, cafeId);
      await clearHomepageSurvey(conn, cafeId);
      const settings = await lockHomepageSettings(conn, cafeId);
      const state = await loadHomepageFeedbackState(conn, cafeId, settings);
      await conn.commit();
      res.json({ ok: true, ...state });
    } catch (error) {
      try { await conn.rollback(); } catch (rollbackError) { console.error('Homepage survey removal rollback failed:', rollbackError); }
      console.error('Homepage survey removal failed:', error);
      res.status(500).json({ error: 'Could not remove the survey from the homepage' });
    } finally { conn.release(); }
  });

  app.get('/api/public/homepage-feedback', async (_req, res) => {
    const cafeId = 1;
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const settings = await lockHomepageSettings(conn, cafeId);
      const state = await loadHomepageFeedbackState(conn, cafeId, settings);
      await conn.commit();
      if (state.homepage_feedback_type !== 'SURVEY' || !state.survey) {
        return res.json({ type: 'GOOGLE_REVIEW' });
      }
      res.json({
        type: 'SURVEY',
        survey_url: `/survey/${encodeURIComponent(state.survey.public_token)}?source=homepage`,
        survey: {
          title: state.survey.title,
          description: state.survey.description,
          logo_url: state.survey.logo_url,
          questions: state.survey.questions.slice(0, 3).map(question => ({
            title: question.title,
            type: question.type
          }))
        }
      });
    } catch (error) {
      try { await conn.rollback(); } catch (rollbackError) { console.error('Public homepage feedback rollback failed:', rollbackError); }
      console.error('Public homepage feedback lookup failed:', error);
      res.status(500).json({ error: 'Could not load homepage feedback' });
    } finally { conn.release(); }
  });

  app.get('/api/surveys/analytics', ...staff, async (req, res) => {
    const cafeId = customerCafeId(req.user), days = Number(req.query.days || 30);
    const surveyId = req.query.survey_id ? Number(req.query.survey_id) : null;
    if (!Number.isSafeInteger(cafeId) || cafeId < 1) return res.status(403).json({ error: 'Cafe access is not configured for this account' });
    if (!Number.isInteger(days) || days < 1 || days > 365) return res.status(400).json({ error: 'Choose a period from 1 to 365 days' });
    if (surveyId !== null && (!Number.isSafeInteger(surveyId) || surveyId < 1)) return res.status(400).json({ error: 'Choose a valid survey' });
    try {
      const conditions = ['r.cafe_id=?', `r.submitted_at>=DATE_SUB(NOW(),INTERVAL ${days} DAY)`];
      const values = [cafeId];
      if (surveyId) { conditions.push('r.survey_id=?'); values.push(surveyId); }
      const [rows] = await pool.query(
        `SELECT r.id,r.survey_id,r.session_id,r.table_id,r.order_id,r.overall_rating,r.internal_note,r.submitted_at,
         s.title survey_title,t.table_name
         FROM survey_responses r JOIN surveys s ON s.id=r.survey_id
         LEFT JOIN cafe_tables t ON t.id=r.table_id
         WHERE ${conditions.join(' AND ')} ORDER BY r.submitted_at DESC LIMIT 500`,
        values
      );
      const responseIds = rows.map(row => Number(row.id));
      const answerMap = await loadResponseAnswers(pool, responseIds);
      const responses = rows.map(row => ({
        ...row, id: Number(row.id), survey_id: Number(row.survey_id),
        session_id: row.session_id == null ? null : Number(row.session_id),
        table_id: row.table_id == null ? null : Number(row.table_id),
        order_id: row.order_id == null ? null : Number(row.order_id),
        overall_rating: row.overall_rating == null ? null : Number(row.overall_rating),
        answers: answerMap.get(Number(row.id)) || []
      }));
      const ratings = responses.map(response => response.overall_rating).filter(Number.isFinite);
      const questions = new Map();
      for (const response of responses) for (const answer of response.answers) {
        if (!questions.has(answer.question_title)) questions.set(answer.question_title, { title: answer.question_title, type: answer.question_type, count: 0, ratings: [], values: {} });
        const metric = questions.get(answer.question_title);
        metric.count += 1;
        if (['STAR_RATING_5', 'STAR_RATING_10', 'EMOJI_RATING', 'RECOMMENDATION'].includes(answer.question_type)) metric.ratings.push(Number(answer.answer));
        const value = Array.isArray(answer.answer) ? answer.answer.join(', ') : String(answer.answer);
        metric.values[value] = (metric.values[value] || 0) + 1;
      }
      const distribution = new Map();
      for (const rating of ratings) distribution.set(rating, (distribution.get(rating) || 0) + 1);
      res.json({
        period_days: days,
        total_responses: responses.length,
        average_rating: ratings.length ? Number((ratings.reduce((sum, value) => sum + value, 0) / ratings.length).toFixed(1)) : null,
        positive_percent: ratings.length ? Math.round(ratings.filter(value => value >= 4).length / ratings.length * 100) : null,
        negative_percent: ratings.length ? Math.round(ratings.filter(value => value <= 2).length / ratings.length * 100) : null,
        rating_distribution: [...distribution].sort((a, b) => a[0] - b[0]).map(([rating, count]) => ({ rating, count })),
        question_analytics: [...questions.values()].map(question => ({
          title: question.title, type: question.type, count: question.count,
          average: question.ratings.length ? Number((question.ratings.reduce((sum, value) => sum + value, 0) / question.ratings.length).toFixed(1)) : null,
          values: question.values
        })),
        responses
      });
    } catch (error) {
      console.error('Survey analytics lookup failed:', error);
      res.status(500).json({ error: 'Could not load survey analytics' });
    }
  });

  app.get('/api/surveys/responses', ...staff, async (req, res) => {
    const cafeId = customerCafeId(req.user);
    const surveyId = req.query.survey_id ? Number(req.query.survey_id) : null;
    const rating = req.query.rating ? Number(req.query.rating) : null;
    const tableName = String(req.query.table || '').trim().slice(0, 60);
    const search = String(req.query.search || '').trim().slice(0, 100);
    const from = String(req.query.from || '').slice(0, 10);
    const to = String(req.query.to || '').slice(0, 10);
    if (surveyId !== null && (!Number.isSafeInteger(surveyId) || surveyId < 1)) return res.status(400).json({ error: 'Choose a valid survey' });
    if (rating !== null && (!Number.isFinite(rating) || rating < 0 || rating > 10)) return res.status(400).json({ error: 'Choose a rating from 0 to 10' });
    const conditions = ['r.cafe_id=?'];
    const values = [cafeId];
    if (surveyId) { conditions.push('r.survey_id=?'); values.push(surveyId); }
    if (rating !== null) { conditions.push('r.overall_rating=?'); values.push(rating); }
    if (tableName) { conditions.push('t.table_name LIKE ?'); values.push(`%${tableName}%`); }
    if (search) { conditions.push('(s.title LIKE ? OR CAST(r.session_id AS CHAR) LIKE ? OR CAST(r.order_id AS CHAR) LIKE ?)'); values.push(`%${search}%`, `%${search}%`, `%${search}%`); }
    if (/^\d{4}-\d{2}-\d{2}$/.test(from)) { conditions.push('r.submitted_at>=?'); values.push(`${from} 00:00:00`); }
    if (/^\d{4}-\d{2}-\d{2}$/.test(to)) { conditions.push('r.submitted_at<=?'); values.push(`${to} 23:59:59`); }
    try {
      const [rows] = await pool.query(
        `SELECT r.id,r.survey_id,r.session_id,r.table_id,r.order_id,r.overall_rating,r.internal_note,r.submitted_at,
         s.title survey_title,t.table_name
         FROM survey_responses r JOIN surveys s ON s.id=r.survey_id
         LEFT JOIN cafe_tables t ON t.id=r.table_id
         WHERE ${conditions.join(' AND ')} ORDER BY r.submitted_at DESC LIMIT 500`,
        values
      );
      const answerMap = await loadResponseAnswers(pool, rows.map(row => Number(row.id)));
      res.json(rows.map(row => ({
        ...row, id: Number(row.id), survey_id: Number(row.survey_id),
        session_id: row.session_id == null ? null : Number(row.session_id),
        table_id: row.table_id == null ? null : Number(row.table_id),
        order_id: row.order_id == null ? null : Number(row.order_id),
        overall_rating: row.overall_rating == null ? null : Number(row.overall_rating),
        answers: answerMap.get(Number(row.id)) || []
      })));
    } catch (error) {
      console.error('Survey response list failed:', error);
      res.status(500).json({ error: 'Could not load survey responses' });
    }
  });

  app.get('/api/surveys/responses/export.csv', ...staff, async (req, res) => {
    const cafeId = customerCafeId(req.user);
    const surveyId = req.query.survey_id ? Number(req.query.survey_id) : null;
    const rating = req.query.rating ? Number(req.query.rating) : null;
    const tableName = String(req.query.table || '').trim().slice(0, 60);
    const search = String(req.query.search || '').trim().slice(0, 100);
    const from = String(req.query.from || '').slice(0, 10);
    const to = String(req.query.to || '').slice(0, 10);
    if (surveyId !== null && (!Number.isSafeInteger(surveyId) || surveyId < 1)) return res.status(400).json({ error: 'Choose a valid survey' });
    if (rating !== null && (!Number.isFinite(rating) || rating < 0 || rating > 10)) return res.status(400).json({ error: 'Choose a rating from 0 to 10' });
    const conditions = ['r.cafe_id=?'];
    const values = [cafeId];
    if (surveyId) { conditions.push('r.survey_id=?'); values.push(surveyId); }
    if (rating !== null) { conditions.push('r.overall_rating=?'); values.push(rating); }
    if (tableName) { conditions.push('t.table_name LIKE ?'); values.push(`%${tableName}%`); }
    if (search) {
      conditions.push('(s.title LIKE ? OR CAST(r.session_id AS CHAR) LIKE ? OR CAST(r.order_id AS CHAR) LIKE ?)');
      values.push(`%${search}%`, `%${search}%`, `%${search}%`);
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(from)) { conditions.push('r.submitted_at>=?'); values.push(`${from} 00:00:00`); }
    if (/^\d{4}-\d{2}-\d{2}$/.test(to)) { conditions.push('r.submitted_at<=?'); values.push(`${to} 23:59:59`); }
    try {
      const [responses] = await pool.query(
        `SELECT r.id,r.session_id,r.order_id,r.overall_rating,r.internal_note,r.submitted_at,t.table_name,s.title survey_title
         FROM survey_responses r JOIN surveys s ON s.id=r.survey_id
         LEFT JOIN cafe_tables t ON t.id=r.table_id
         WHERE ${conditions.join(' AND ')} ORDER BY r.submitted_at DESC LIMIT 10000`,
        values
      );
      const answerMap = await loadResponseAnswers(pool, responses.map(row => Number(row.id)));
      const header = ['Survey', 'Submitted At', 'Table', 'Session ID', 'Order ID', 'Overall Rating', 'Question', 'Answer', 'Internal Note'];
      const lines = [header.map(csvCell).join(',')];
      for (const response of responses) {
        const answers = answerMap.get(Number(response.id)) || [];
        const valuesToExport = answers.length ? answers : [{ question_title: '', answer: '' }];
        for (const answer of valuesToExport) {
          lines.push([
            response.survey_title, response.submitted_at, response.table_name, response.session_id,
            response.order_id, response.overall_rating, answer.question_title,
            answer.answer === '' ? '' : JSON.stringify(answer.answer), response.internal_note
          ].map(csvCell).join(','));
        }
      }
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="survey-responses.csv"');
      res.send(`\uFEFF${lines.join('\r\n')}`);
    } catch (error) {
      console.error('Survey response export failed:', error);
      res.status(500).json({ error: 'Could not export survey responses' });
    }
  });

  app.patch('/api/surveys/responses/:id/note', ...admin, async (req, res) => {
    const id = Number(req.params.id), cafeId = customerCafeId(req.user);
    const note = String(req.body?.internal_note || '').trim();
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid response ID' });
    if (note.length > 2000) return res.status(400).json({ error: 'Internal notes must be under 2,000 characters' });
    const [result] = await pool.query('UPDATE survey_responses SET internal_note=? WHERE id=? AND cafe_id=?', [note, id, cafeId]);
    if (!result.affectedRows) return res.status(404).json({ error: 'Survey response not found' });
    res.json({ ok: true });
  });

  app.post('/api/customer/:token/orders/:orderId/experience', async (req, res) => {
    const orderId = Number(req.params.orderId);
    const sessionCode = String(req.body?.session_code || '');
    const clientToken = String(req.body?.client_token || '');
    const action = String(req.body?.action || '');
    if (!Number.isSafeInteger(orderId) || orderId < 1
        || !/^[0-9a-f-]{36}$/i.test(sessionCode)
        || !/^[0-9a-f-]{36}$/i.test(clientToken)
        || !['START_CONFIRMATION', 'FINISH_CONFIRMATION', 'SKIP_FEEDBACK'].includes(action)) {
      return res.status(400).json({ error: 'Invalid order experience request' });
    }
    if (action === 'FINISH_CONFIRMATION' && req.body?.dismiss !== undefined && typeof req.body.dismiss !== 'boolean') {
      return res.status(400).json({ error: 'Confirmation dismissal must be true or false' });
    }
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [rows] = await conn.query(
        `SELECT o.id,o.session_id,o.status,s.status session_status,s.session_code,t.qr_token,t.cafe_id,
          e.confirmation_started_at,e.confirmation_dismissed_at,e.feedback_status
         FROM orders o
         JOIN customer_sessions s ON s.id=o.session_id
         JOIN cafe_tables t ON t.id=s.table_id
         JOIN customer_order_experiences e ON e.order_id=o.id AND e.session_id=o.session_id
         WHERE o.id=? AND s.session_code=? AND t.qr_token=? FOR UPDATE`,
        [orderId, sessionCode, req.params.token]
      );
      if (!rows.length) {
        await conn.rollback();
        return res.status(404).json({ error: 'Order experience not found' });
      }
      const experience = rows[0];
      const [clients] = await conn.query(
        'SELECT id FROM session_ordering_clients WHERE session_id=? AND client_token=? LIMIT 1',
        [experience.session_id, clientToken]
      );
      if (!clients.length) {
        await conn.rollback();
        return res.status(403).json({ error: 'This device is not part of the customer session' });
      }
      if ((experience.session_status !== 'ACTIVE' && action !== 'SKIP_FEEDBACK')
          || !['ACCEPTED', 'PREPARING', 'READY', 'SERVED'].includes(experience.status)) {
        await conn.rollback();
        return res.status(409).json({ error: 'This order is not available in the active customer session' });
      }
      if (action === 'START_CONFIRMATION') {
        const [result] = await conn.query(
          `UPDATE customer_order_experiences SET confirmation_started_at=COALESCE(confirmation_started_at,NOW(3))
           WHERE order_id=? AND session_id=?`,
          [orderId, experience.session_id]
        );
        const [started] = await conn.query(
          `SELECT UNIX_TIMESTAMP(confirmation_started_at)*1000 confirmation_started_at_ms,
            UNIX_TIMESTAMP(NOW(3))*1000 server_now_ms
           FROM customer_order_experiences WHERE order_id=?`,
          [orderId]
        );
        await conn.commit();
        return res.json({
          confirmation_started_at_ms: Number(started[0].confirmation_started_at_ms),
          server_now_ms: Number(started[0].server_now_ms),
          started: Boolean(result.affectedRows && !experience.confirmation_started_at),
          feedback_status: experience.feedback_status
        });
      }
      if (action === 'SKIP_FEEDBACK') {
        if (experience.feedback_status === 'OPENED') {
          await conn.query(
            `UPDATE customer_order_experiences SET feedback_status='SKIPPED',feedback_completed_at=NOW(3)
             WHERE order_id=? AND session_id=? AND feedback_status='OPENED'`,
            [orderId, experience.session_id]
          );
        }
        const [state] = await conn.query('SELECT feedback_status FROM customer_order_experiences WHERE order_id=?', [orderId]);
        await conn.commit();
        return res.json({ feedback_status: state[0].feedback_status });
      }
      const dismiss = req.body?.dismiss === true;
      if (!experience.confirmation_started_at) {
        await conn.rollback();
        return res.status(409).json({ error: 'The confirmation screen has not started' });
      }
      const [stateRows] = await conn.query(
        `SELECT confirmation_started_at,confirmation_dismissed_at,feedback_status,
          TIMESTAMPDIFF(MICROSECOND,confirmation_started_at,NOW(3)) >= 15000000 AS elapsed
         FROM customer_order_experiences WHERE order_id=?`,
        [orderId]
      );
      const state = stateRows[0];
      if (!state.confirmation_dismissed_at && !dismiss && !Number(state.elapsed)) {
        await conn.rollback();
        return res.status(409).json({ error: 'The confirmation screen must remain visible for 15 seconds' });
      }
      let newlyOpened = false;
      let feedbackStatus = state.feedback_status;
      if (!state.confirmation_dismissed_at) {
        const settings = await loadSettings(conn, Number(experience.cafe_id));
        let feedbackConfig = null;
        if (settings.feedback_enabled && settings.after_order_acceptance) {
          if (settings.feedback_mode === 'GOOGLE_REVIEW'
              && settings.google_review_enabled && isGoogleReviewUrl(settings.google_review_url)) {
            feedbackConfig = {
              mode: 'GOOGLE_REVIEW',
              google_review_url: settings.google_review_url,
              invitation_text: settings.invitation_text
            };
          } else if (settings.feedback_mode === 'CUSTOM_SURVEY') {
            const survey = await selectedPublicSurvey(conn, settings, Number(experience.cafe_id));
            if (survey) {
              feedbackConfig = {
                mode: 'CUSTOM_SURVEY',
                survey_id: Number(survey.id),
                survey_token: survey.public_token,
                invitation_text: settings.invitation_text
              };
            }
          }
          feedbackStatus = feedbackConfig ? 'OPENED' : 'UNAVAILABLE';
        } else {
          feedbackStatus = 'UNAVAILABLE';
        }
        await conn.query(
          `UPDATE customer_order_experiences
           SET confirmation_dismissed_at=NOW(3),feedback_status=?,feedback_config=?,
            feedback_started_at=IF(?='OPENED',NOW(3),NULL)
           WHERE order_id=? AND session_id=? AND confirmation_dismissed_at IS NULL`,
          [feedbackStatus, feedbackConfig ? JSON.stringify(feedbackConfig) : null, feedbackStatus, orderId, experience.session_id]
        );
        newlyOpened = feedbackStatus === 'OPENED';
      }
      await conn.commit();
      res.json({
        confirmation_dismissed: true,
        feedback_status: feedbackStatus,
        newly_opened: newlyOpened
      });
    } catch (error) {
      try { await conn.rollback(); } catch (rollbackError) { console.error('Order experience rollback failed:', rollbackError); }
      console.error('Customer order experience update failed:', error);
      res.status(500).json({ error: 'Could not update this order experience' });
    } finally {
      conn.release();
    }
  });

  app.get('/api/surveys/:id/responses.csv', ...staff, async (req, res) => {
    const surveyId = Number(req.params.id), cafeId = customerCafeId(req.user);
    if (!Number.isSafeInteger(surveyId) || surveyId < 1) return res.status(400).json({ error: 'Invalid survey ID' });
    const [surveyRows] = await pool.query('SELECT title FROM surveys WHERE id=? AND cafe_id=?', [surveyId, cafeId]);
    if (!surveyRows.length) return res.status(404).json({ error: 'Survey not found' });
    const [responses] = await pool.query(
      `      SELECT r.id,r.session_id,r.order_id,r.overall_rating,r.internal_note,r.submitted_at,t.table_name
       FROM survey_responses r LEFT JOIN cafe_tables t ON t.id=r.table_id
       WHERE r.survey_id=? AND r.cafe_id=? ORDER BY r.submitted_at DESC LIMIT 10000`,
      [surveyId, cafeId]
    );
    const answerMap = await loadResponseAnswers(pool, responses.map(row => Number(row.id)));
    const header = ['Survey', 'Submitted At', 'Table', 'Session ID', 'Order ID', 'Overall Rating', 'Question', 'Answer', 'Internal Note'];
    const lines = [header.map(csvCell).join(',')];
    for (const response of responses) {
      const answers = answerMap.get(Number(response.id)) || [];
      if (!answers.length) lines.push([surveyRows[0].title,response.submitted_at,response.table_name,response.session_id,response.order_id,response.overall_rating,'','',response.internal_note].map(csvCell).join(','));
      for (const answer of answers) lines.push([
        surveyRows[0].title,response.submitted_at,response.table_name,response.session_id,response.order_id,
        response.overall_rating,answer.question_title,JSON.stringify(answer.answer),response.internal_note
      ].map(csvCell).join(','));
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="survey-${surveyId}-responses.csv"`);
    res.send(`\uFEFF${lines.join('\r\n')}`);
  });

  app.get('/api/surveys/:id/responses/:responseId', ...staff, async (req, res) => {
    const id = Number(req.params.id), responseId = Number(req.params.responseId), cafeId = customerCafeId(req.user);
    if (![id, responseId].every(value => Number.isSafeInteger(value) && value > 0)) return res.status(400).json({ error: 'Invalid survey response' });
    const [rows] = await pool.query(
      `SELECT r.id,r.survey_id,r.session_id,r.table_id,r.order_id,r.overall_rating,r.internal_note,r.submitted_at,t.table_name
       FROM survey_responses r LEFT JOIN cafe_tables t ON t.id=r.table_id
       WHERE r.id=? AND r.survey_id=? AND r.cafe_id=?`,
      [responseId, id, cafeId]
    );
    if (!rows.length) return res.status(404).json({ error: 'Survey response not found' });
    const answerMap = await loadResponseAnswers(pool, [responseId]);
    res.json({ ...rows[0], answers: answerMap.get(responseId) || [] });
  });

  async function authorizedPublicSurvey(executor, token, source, sessionData) {
    if (!['qr', 'direct', 'session', 'homepage'].includes(source)) return { error: 'Choose a valid survey access method', status: 400 };
    if (source === 'session' && !sessionData) return { error: 'A valid customer session is required', status: 400 };
    const [rows] = await executor.query(
      `SELECT s.*,ss.feedback_mode,ss.feedback_enabled,ss.selected_survey_id,ss.through_table_qr,ss.through_direct_link,
       ss.homepage_feedback_type,ss.homepage_survey_id
       FROM surveys s LEFT JOIN survey_settings ss ON ss.cafe_id=s.cafe_id
       WHERE s.public_token=? AND s.status='PUBLISHED' LIMIT 1`,
      [token]
    );
    if (!rows.length) return { error: 'Survey is not available', status: 404 };
    const survey = await loadSurvey(executor, rows[0].id, Number(rows[0].cafe_id));
    if (!survey || !surveyIsInDateRange(survey)) return { error: 'Survey is not available during these dates', status: 404 };
    let context = null;
    const acceptanceFeedback = sessionData?.trigger === 'AFTER_ORDER_ACCEPTANCE';
    if (sessionData) {
      context = await feedbackContext(executor, sessionData);
      if (context.error) return context;
    }
    if (acceptanceFeedback) {
      const config = context.session.order_feedback_config;
      if (config?.mode !== 'CUSTOM_SURVEY' || Number(config.survey_id) !== Number(survey.id)
          || config.survey_token !== survey.public_token) {
        return { error: 'This survey was not selected for this order', status: 404 };
      }
    } else if (source === 'homepage') {
      if (rows[0].homepage_feedback_type !== 'SURVEY'
          || Number(rows[0].homepage_survey_id) !== Number(survey.id)) {
        return { error: 'This survey is not currently published on the homepage', status: 404 };
      }
    } else if (!rows[0].feedback_enabled || rows[0].feedback_mode !== 'CUSTOM_SURVEY'
        || Number(rows[0].selected_survey_id) !== Number(survey.id)) {
      return { error: 'This survey is not the cafe’s selected feedback form', status: 404 };
    }
    if (source === 'qr' && !rows[0].through_table_qr) return { error: 'Survey QR access is disabled', status: 404 };
    if (source === 'direct' && !rows[0].through_direct_link) return { error: 'Direct survey links are disabled', status: 404 };
    if (sessionData) {
      const [responseRows] = acceptanceFeedback
        ? await executor.query('SELECT id FROM survey_responses WHERE survey_id=? AND order_id=? LIMIT 1', [survey.id, context.session.order_feedback_id])
        : await executor.query(
          'SELECT response_id AS id FROM survey_response_session_submissions WHERE survey_id=? AND session_id=? LIMIT 1',
          [survey.id, context.session.id]
        );
      return {
        survey,
        settings: settingsForOrderFeedback(context, sessionData.trigger),
        session: context.session,
        submitted: responseRows.length > 0
      };
    }
    return { survey, settings: await loadSettings(executor, Number(rows[0].cafe_id)), session: null, submitted: false };
  }

  app.get('/api/survey/public/:token', async (req, res) => {
    const source = String(req.query.source || 'direct');
    let sessionData = null;
    if (req.query.trigger) {
      sessionData = {
        token: String(req.query.table_token || ''), sessionCode: String(req.query.session_code || ''),
        clientToken: String(req.query.client_token || ''), trigger: String(req.query.trigger),
        orderId: req.query.order_id
      };
    }
    try {
      const result = await authorizedPublicSurvey(pool, req.params.token, source, sessionData);
      if (result.error) return res.status(result.status).json({ error: result.error });
      res.json({ survey: result.survey, invitation_text: result.settings.invitation_text, submitted: result.submitted });
    } catch (error) {
      console.error('Public survey lookup failed:', error);
      res.status(500).json({ error: 'Could not load this survey' });
    }
  });

  app.post('/api/survey/public/:token/responses', submitLimiter, async (req, res) => {
    const responseToken = String(req.body?.response_token || '');
    if (!/^[0-9a-f-]{36}$/i.test(responseToken)) return res.status(400).json({ error: 'A valid response token is required' });
    const source = String(req.body?.source || 'direct');
    let sessionData = null;
    if (req.body?.trigger) {
      sessionData = {
        token: String(req.body?.table_token || ''), sessionCode: String(req.body?.session_code || ''),
        clientToken: String(req.body?.client_token || ''), trigger: String(req.body.trigger),
        orderId: req.body?.order_id
      };
    }
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const result = await authorizedPublicSurvey(conn, req.params.token, source, sessionData);
      if (result.error) { await conn.rollback(); return res.status(result.status).json({ error: result.error }); }
      if (result.submitted) { await conn.rollback(); return res.status(409).json({ error: 'A response was already submitted for this session' }); }
      const answerValidation = validateSurveyAnswers(result.survey.questions, req.body?.answers);
      if (answerValidation.error) { await conn.rollback(); return res.status(400).json({ error: answerValidation.error }); }
      const answers = answerValidation.answers;
      const ratingQuestion = result.survey.questions.find(question =>
        ['STAR_RATING_5','STAR_RATING_10','EMOJI_RATING','RECOMMENDATION'].includes(question.type)
        && answers[String(question.id)] !== undefined
      );
      const ratingAnswer = ratingQuestion ? Number(answers[String(ratingQuestion.id)]) : NaN;
      const normalizedRating = Number.isFinite(ratingAnswer)
        ? Number((ratingAnswer * (ratingQuestion.type === 'STAR_RATING_10' || ratingQuestion.type === 'RECOMMENDATION' ? 0.5 : 1)).toFixed(2))
        : null;
      const responseTrigger = sessionData?.trigger || null;
      const [inserted] = await conn.query(
        `INSERT INTO survey_responses(survey_id,cafe_id,response_token,session_id,table_id,order_id,trigger_type,overall_rating)
         VALUES(?,?,?,?,?,?,?,?)`,
        [
          result.survey.id, result.survey.cafe_id, responseToken, result.session?.id || null,
          result.session?.table_id || null, sessionData?.orderId || null, responseTrigger, normalizedRating
        ]
      );
      if (result.session && responseTrigger !== 'AFTER_ORDER_ACCEPTANCE') {
        await conn.query(
          'INSERT INTO survey_response_session_submissions(survey_id,session_id,response_id) VALUES(?,?,?)',
          [result.survey.id, result.session.id, inserted.insertId]
        );
      }
      for (const question of result.survey.questions) {
        const answer = answers[String(question.id)];
        if (answer === undefined) continue;
        await conn.query(
          `INSERT INTO survey_answers(response_id,question_id,question_title,question_type,answer_json)
           VALUES(?,?,?,?,?)`,
          [inserted.insertId, question.id, question.title, question.type, JSON.stringify(answer)]
        );
      }
      if (responseTrigger === 'AFTER_ORDER_ACCEPTANCE') {
        const [updated] = await conn.query(
          `UPDATE customer_order_experiences
           SET feedback_status='COMPLETED',feedback_completed_at=NOW(3)
           WHERE order_id=? AND session_id=? AND feedback_status='OPENED'`,
          [sessionData.orderId, result.session?.id]
        );
        if (!updated.affectedRows) {
          await conn.rollback();
          return res.status(409).json({ error: 'This order feedback is no longer available' });
        }
      }
      await conn.commit();
      res.status(201).json({ ok: true, thank_you_message: result.survey.thank_you_message });
    } catch (error) {
      try { await conn.rollback(); } catch (rollbackError) { console.error('Survey response rollback failed:', rollbackError); }
      if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'A response was already submitted' });
      console.error('Survey response submission failed:', error);
      res.status(error.status || 500).json({ error: error.status ? error.message : 'Could not save survey response' });
    } finally { conn.release(); }
  });

  app.get('/api/customer/:token/feedback', async (req, res) => {
    const input = {
      token: req.params.token,
      sessionCode: String(req.query.session_code || ''),
      clientToken: String(req.query.client_token || ''),
      trigger: String(req.query.trigger || ''),
      orderId: req.query.order_id
    };
    try {
      const context = await feedbackContext(pool, input);
      if (context.error) return res.status(context.status).json({ error: context.error });
      const settings = settingsForOrderFeedback(context, input.trigger);
      if (settings.feedback_mode === 'GOOGLE_REVIEW') {
        const configured = settings.google_review_enabled && isGoogleReviewUrl(settings.google_review_url);
        if (!configured) return res.json({ mode: settings.feedback_mode, configured: false });
        const clickUrl = `/api/customer/${encodeURIComponent(req.params.token)}/feedback/google-review?${new URLSearchParams({
          session_code: input.sessionCode, client_token: input.clientToken, trigger: input.trigger,
          ...(input.orderId ? { order_id: String(input.orderId) } : {})
        })}`;
        return res.json({ mode: 'GOOGLE_REVIEW', configured: true, invitation_text: settings.invitation_text, google_review_url: clickUrl });
      }
      const survey = await selectedPublicSurvey(pool, settings, Number(context.session.cafe_id));
      if (!survey) return res.json({ mode: 'CUSTOM_SURVEY', configured: false });
      const acceptanceFeedback = input.trigger === 'AFTER_ORDER_ACCEPTANCE';
      const [existing] = acceptanceFeedback
        ? await pool.query('SELECT id FROM survey_responses WHERE survey_id=? AND order_id=? LIMIT 1', [survey.id, context.session.order_feedback_id])
        : await pool.query(
          'SELECT response_id AS id FROM survey_response_session_submissions WHERE survey_id=? AND session_id=? LIMIT 1',
          [survey.id, context.session.id]
        );
      const params = new URLSearchParams({
        source: 'session', trigger: input.trigger, table_token: input.token,
        session_code: input.sessionCode, client_token: input.clientToken,
        ...(input.orderId ? { order_id: String(input.orderId) } : {})
      });
      const url = `/survey/${survey.public_token}?${params}`;
      return res.json({
        mode: 'CUSTOM_SURVEY', configured: true, invitation_text: settings.invitation_text,
        survey_title: survey.title, survey_url: url, submitted: existing.length > 0
      });
    } catch (error) {
      console.error('Customer feedback selection lookup failed:', error);
      res.status(500).json({ error: 'Could not load customer feedback selection' });
    }
  });

  app.get('/api/customer/:token/feedback/google-review', async (req, res) => {
    const input = {
      token: req.params.token, sessionCode: String(req.query.session_code || ''),
      clientToken: String(req.query.client_token || ''), trigger: String(req.query.trigger || ''),
      orderId: req.query.order_id
    };
    try {
      const context = await feedbackContext(pool, input);
      if (context.error) return res.status(context.status).json({ error: context.error });
      if (input.trigger === 'AFTER_ORDER_ACCEPTANCE' && context.session.order_feedback_status !== 'OPENED') {
        return res.status(409).json({ error: 'The Google Review link is no longer available for this order' });
      }
      const settings = settingsForOrderFeedback(context, input.trigger);
      if (settings.feedback_mode !== 'GOOGLE_REVIEW' || !settings.google_review_enabled || !isGoogleReviewUrl(settings.google_review_url)) {
        return res.status(409).json({ error: 'Google Review is not the selected configured feedback form' });
      }
      try {
        await pool.query(
          'INSERT INTO google_review_clicks(cafe_id,session_id,order_id) VALUES(?,?,?)',
          [context.session.cafe_id, context.session.id, input.trigger === 'AFTER_ORDER_ACCEPTANCE' ? context.session.order_feedback_id : null]
        );
      } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'The Google Review link was already opened for this order' });
        throw error;
      }
      res.redirect(302, settings.google_review_url);
    } catch (error) {
      console.error('Google Review redirect failed:', error);
      res.status(500).json({ error: 'Could not open the Google Review page' });
    }
  });
}
