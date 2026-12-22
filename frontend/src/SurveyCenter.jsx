import React, { useEffect, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { CustomerSurveyForm } from './SurveyCustomer.jsx';
import './survey-feedback.css';
import './survey-center.css';

const QUESTION_TYPES = [
  ['STAR_RATING_5', 'Star Rating (1–5)'],
  ['STAR_RATING_10', 'Star Rating (1–10)'],
  ['EMOJI_RATING', 'Emoji Rating'],
  ['SHORT_TEXT', 'Short Text Answer'],
  ['LONG_TEXT', 'Long Text Answer'],
  ['SINGLE_CHOICE', 'Single Choice'],
  ['MULTIPLE_CHOICE', 'Multiple Choice'],
  ['YES_NO', 'Yes / No'],
  ['DROPDOWN', 'Dropdown'],
  ['NUMBER', 'Number Input'],
  ['RECOMMENDATION', 'Recommendation Rating']
];
const CHOICE_TYPES = new Set(['SINGLE_CHOICE', 'MULTIPLE_CHOICE', 'DROPDOWN']);
const makeId = () => crypto.randomUUID();
function isHomepageEligible(survey) {
  if (survey?.status !== 'PUBLISHED') return false;
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  return (!survey.starts_on || survey.starts_on <= today)
    && (!survey.ends_on || survey.ends_on >= today);
}
const newQuestion = () => ({ id: makeId(), title: '', description: '', type: 'STAR_RATING_5', required: true, allow_other: false, options: [] });
const emptySurvey = () => ({
  title: 'Untitled Survey', description: '', welcome_message: '', thank_you_message: 'Thank you for being a part of The Elevene 11 Cafe!',
  logo_url: '', starts_on: '', ends_on: '', status: 'DRAFT', background_theme: 'mint',
  primary_color: '#08764f', submit_button_text: 'Submit Feedback', questions: []
});

const TEMPLATES = [
  { name: 'Customer Experience', description: 'Learn about the full cafe visit.', questions: [
    { title: 'How was your overall experience?', description: '', type: 'STAR_RATING_5', required: true, allow_other: false, options: [] },
    { title: 'What could we improve?', description: '', type: 'LONG_TEXT', required: false, allow_other: false, options: [] },
    { title: 'Would you recommend us?', description: '', type: 'RECOMMENDATION', required: true, allow_other: false, options: [] }
  ] },
  { name: 'Food & Service', description: 'Rate food quality, service and cleanliness.', questions: [
    { title: 'Rate the food quality', description: '', type: 'STAR_RATING_5', required: true, allow_other: false, options: [] },
    { title: 'Rate our service', description: '', type: 'STAR_RATING_5', required: true, allow_other: false, options: [] },
    { title: 'How clean was the cafe?', description: '', type: 'STAR_RATING_5', required: true, allow_other: false, options: [] }
  ] },
  { name: 'Quick Visit', description: 'A short survey for fast feedback.', questions: [
    { title: 'Did you enjoy your visit?', description: '', type: 'YES_NO', required: true, allow_other: false, options: [] },
    { title: 'What did you enjoy most?', description: '', type: 'SINGLE_CHOICE', required: false, allow_other: true, options: ['Food', 'Coffee', 'Ambience', 'Service'] }
  ] }
];

function useSurveyList(api) {
  const [surveys, setSurveys] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const refresh = async () => {
    setLoading(true);
    try { setSurveys(await api('/surveys')); setError(''); }
    catch (requestError) { setError(requestError.message); }
    finally { setLoading(false); }
  };
  useEffect(() => { refresh(); }, []);
  return { surveys, setSurveys, error, setError, loading, refresh };
}

function AdminPageHeading({ title, description, action }) {
  return <div className="admin-page-heading"><div><h1>{title}</h1><p>{description}</p></div>{action}</div>;
}

function SurveyDashboard({ api }) {
  const [days, setDays] = useState('30');
  const [surveyId, setSurveyId] = useState('');
  const [data, setData] = useState(null);
  const [surveys, setSurveys] = useState([]);
  const [error, setError] = useState('');
  useEffect(() => { api('/surveys').then(setSurveys).catch(requestError => setError(requestError.message)); }, [api]);
  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({ days });
    if (surveyId) params.set('survey_id', surveyId);
    api(`/surveys/dashboard?${params}`).then(result => { if (active) setData(result); })
      .catch(requestError => { if (active) setError(requestError.message); });
    return () => { active = false; };
  }, [api, days, surveyId]);
  const maxRatingCount = Math.max(1, ...(data?.rating_distribution || []).map(item => item.count));
  return <div className="survey-center-page">
    <AdminPageHeading title="Survey Dashboard" description="Customer feedback and survey performance from saved responses."
      action={<Link className="primary survey-create-link" to="/surveys/create">＋ Create Survey</Link>}/>
    {error && <p className="error admin-page-message" role="alert">{error}</p>}
    <div className="survey-filter-toolbar">
      <label>Period<select value={days} onChange={event => setDays(event.target.value)}><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option><option value="365">Last 12 months</option></select></label>
      <label>Survey<select value={surveyId} onChange={event => setSurveyId(event.target.value)}><option value="">All surveys</option>{surveys.map(survey => <option value={survey.id} key={survey.id}>{survey.title}</option>)}</select></label>
    </div>
    <div className="survey-dashboard-stats">
      <article><span>▧</span><small>Total Surveys</small><b>{data?.total_surveys ?? '—'}</b></article>
      <article><span>✓</span><small>Published Surveys</small><b>{data?.published_surveys ?? '—'}</b></article>
      <article><span>◷</span><small>Draft Surveys</small><b>{data?.draft_surveys ?? '—'}</b></article>
      <article><span>▣</span><small>Total Responses</small><b>{data?.total_responses ?? '—'}</b></article>
      <article><span>★</span><small>Average Rating</small><b>{data?.average_rating == null ? '—' : `${data.average_rating}/5`}</b></article>
      <article><span>↗</span><small>Google Review Clicks</small><b>{data?.google_review_clicks ?? '—'}</b></article>
    </div>
    <div className="survey-dashboard-grid">
      <section className="survey-center-card">
        <header><div><h2>Rating Distribution</h2><p>Customer ratings during the selected period.</p></div></header>
        {(data?.rating_distribution || []).length ? <div className="survey-rating-bars">
          {[1, 2, 3, 4, 5].map(rating => {
            const count = data.rating_distribution.find(item => item.rating === rating)?.count || 0;
            return <div key={rating}><b>{rating} ★</b><span><i style={{ width: `${count / maxRatingCount * 100}%` }}/></span><small>{count}</small></div>;
          })}
        </div> : <p className="survey-empty">No ratings in this period.</p>}
      </section>
      <section className="survey-center-card">
        <header><div><h2>Recent Responses</h2><p>Latest saved survey responses.</p></div><Link to="/surveys/responses">View all →</Link></header>
        {data?.recent_responses?.length ? <div className="survey-recent-list">{data.recent_responses.map(item => <article key={item.id}>
          <span className="survey-recent-rating">{item.overall_rating ? `${item.overall_rating} ★` : '—'}</span>
          <div><b>{item.survey_title}</b><small>{item.table_name || 'Direct link'}{item.session_id ? ` · Session #${item.session_id}` : ''}</small></div>
          <time>{new Date(item.submitted_at).toLocaleDateString()}</time>
        </article>)}</div> : <p className="survey-empty">No customer feedback yet.</p>}
      </section>
    </div>
    <section className="survey-quick-links">
      <Link to="/surveys/create"><b>＋</b><span>Create a survey</span></Link>
      <Link to="/surveys/manage"><b>▤</b><span>Manage surveys</span></Link>
      <Link to="/surveys/analytics"><b>◫</b><span>Feedback analytics</span></Link>
    </section>
  </div>;
}

function SurveyBuilder({ api, surveyId, role }) {
  const navigate = useNavigate();
  const [survey, setSurvey] = useState(emptySurvey);
  const [loading, setLoading] = useState(Boolean(surveyId));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [templateOpen, setTemplateOpen] = useState(false);
  const [previewMode, setPreviewMode] = useState('mobile');
  const [previewVisible, setPreviewVisible] = useState(true);
  const [qr, setQr] = useState(null);
  const canEdit = role === 'ADMIN';

  useEffect(() => {
    if (!surveyId) { setSurvey(emptySurvey()); setLoading(false); return; }
    let active = true;
    setLoading(true);
    api(`/surveys/${surveyId}`).then(value => { if (active) setSurvey(value); })
      .catch(requestError => { if (active) setError(requestError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [api, surveyId]);

  function updateField(field, value) { setSurvey(current => ({ ...current, [field]: value })); }
  function updateQuestion(index, patch) {
    setSurvey(current => ({ ...current, questions: current.questions.map((question, i) => i === index ? { ...question, ...patch } : question) }));
  }
  function moveQuestion(from, to) {
    setSurvey(current => {
      if (to < 0 || to >= current.questions.length) return current;
      const questions = [...current.questions];
      const [item] = questions.splice(from, 1);
      questions.splice(to, 0, item);
      return { ...current, questions };
    });
  }
  function moveOption(questionIndex, optionIndex, offset) {
    const question = survey.questions[questionIndex];
    const next = [...question.options];
    const target = optionIndex + offset;
    if (target < 0 || target >= next.length) return;
    [next[optionIndex], next[target]] = [next[target], next[optionIndex]];
    updateQuestion(questionIndex, { options: next });
  }
  async function save(status = 'DRAFT') {
    if (!canEdit) return;
    setSaving(true); setError(''); setMessage('');
    try {
      const body = { ...survey, status };
      const result = surveyId
        ? await api(`/surveys/${surveyId}`, { method: 'PUT', body: JSON.stringify(body) })
        : await api('/surveys', { method: 'POST', body: JSON.stringify(body) });
      setSurvey(result);
      setMessage(status === 'PUBLISHED' ? 'Survey published.' : status === 'DRAFT' ? 'Survey saved as draft.' : 'Survey changes saved.');
      if (!surveyId) navigate(`/surveys/${result.id}/edit`, { replace: true });
      return result;
    } catch (requestError) {
      setError(requestError.message);
      return null;
    } finally { setSaving(false); }
  }
  async function duplicateSurvey() {
    if (!surveyId) return save('DRAFT');
    setSaving(true); setError('');
    try {
      const copy = await api(`/surveys/${surveyId}/duplicate`, { method: 'POST' });
      navigate(`/surveys/${copy.id}/edit`);
    } catch (requestError) { setError(requestError.message); }
    finally { setSaving(false); }
  }
  async function generateQr() {
    if (!surveyId || survey.status !== 'PUBLISHED') return;
    try { setQr(await api(`/surveys/${surveyId}/qr`)); setError(''); }
    catch (requestError) { setError(requestError.message); }
  }
  async function copyLink() {
    if (!survey.public_token || survey.status !== 'PUBLISHED') return;
    const url = `${window.location.origin}/survey/${survey.public_token}?source=direct`;
    try { await navigator.clipboard.writeText(url); setMessage('Survey link copied. It is available when this survey is selected in Feedback Form Settings.'); }
    catch (copyError) { setError(`Could not copy survey link: ${copyError.message}`); }
  }
  function applyTemplate(template) {
    setSurvey(current => ({
      ...emptySurvey(), title: template.name, description: template.description,
      questions: template.questions.map(question => ({ ...question, id: makeId() }))
    }));
    setTemplateOpen(false);
  }
  const previewSurvey = { ...survey, id: survey.id || 'live-preview' };

  if (loading) return <p className="survey-loading">Loading survey…</p>;
  return <div className="survey-center-page survey-builder-page">
    <AdminPageHeading title={surveyId ? 'Edit Survey' : 'Create Survey'} description="Build a custom customer form and preview the real survey as you edit." action={<Link className="secondary survey-back-link" to="/surveys/manage">← Manage Surveys</Link>}/>
    {error && <p className="error admin-page-message" role="alert">{error}</p>}
    {message && <p className="notice admin-page-message" role="status">{message}</p>}
    <div className="survey-builder-tabs">
      <button type="button" className={!templateOpen ? 'active' : ''} onClick={() => setTemplateOpen(false)}>✎ Manual Builder</button>
      <button type="button" className={templateOpen ? 'active' : ''} onClick={() => setTemplateOpen(true)}>▦ Template Library</button>
    </div>
    {templateOpen ? <section className="survey-template-library">
      <header><h2>Ready-made Templates</h2><p>Select a sample to load it into the editable manual builder.</p></header>
      <div>{TEMPLATES.map(template => <article key={template.name}><span>▣</span><h3>{template.name}</h3><p>{template.description}</p><small>{template.questions.length} sample questions</small><button type="button" className="secondary" onClick={() => applyTemplate(template)}>Use Template</button></article>)}</div>
    </section> : <>
      <div className="survey-builder-layout">
        <div className="survey-builder-main">
          <section className="survey-builder-section">
            <header><b>1</b><div><h2>Survey Details</h2><p>Set the title, messages and appearance.</p></div></header>
            <div className="survey-details-grid">
              <label>Survey Title *<input maxLength={180} value={survey.title} disabled={!canEdit} onChange={event => updateField('title', event.target.value)}/></label>
              <label>Survey Description<textarea maxLength={1000} value={survey.description} disabled={!canEdit} onChange={event => updateField('description', event.target.value)}/></label>
              <label>Welcome Message<textarea maxLength={500} value={survey.welcome_message} disabled={!canEdit} onChange={event => updateField('welcome_message', event.target.value)}/></label>
              <label>Thank You Message<textarea maxLength={500} value={survey.thank_you_message} disabled={!canEdit} onChange={event => updateField('thank_you_message', event.target.value)}/></label>
              <label>Survey Logo URL<input maxLength={500} type="url" value={survey.logo_url || ''} disabled={!canEdit} onChange={event => updateField('logo_url', event.target.value)} placeholder="https://… or /uploads/…"/></label>
              <label>Survey Status<select value={survey.status} disabled={!canEdit} onChange={event => updateField('status', event.target.value)}>{['DRAFT','PUBLISHED','PAUSED','COMPLETED','ARCHIVED'].map(status => <option key={status} value={status}>{status[0]+status.slice(1).toLowerCase()}</option>)}</select></label>
              <label>Start Date<input type="date" value={survey.starts_on || ''} disabled={!canEdit} onChange={event => updateField('starts_on', event.target.value)}/></label>
              <label>End Date<input type="date" value={survey.ends_on || ''} disabled={!canEdit} onChange={event => updateField('ends_on', event.target.value)}/></label>
              <label>Background Theme<select value={survey.background_theme} disabled={!canEdit} onChange={event => updateField('background_theme', event.target.value)}><option value="mint">Mint White</option><option value="cream">Warm Cream</option><option value="forest">Forest Green</option><option value="rose">Soft Rose</option></select></label>
              <label>Primary Color<input type="color" value={survey.primary_color} disabled={!canEdit} onChange={event => updateField('primary_color', event.target.value)}/></label>
              <label>Submit Button Text<input maxLength={60} value={survey.submit_button_text} disabled={!canEdit} onChange={event => updateField('submit_button_text', event.target.value)}/></label>
            </div>
          </section>
          <section className="survey-builder-section survey-question-section">
            <header><b>2</b><div><h2>Add Your Questions</h2><p>Write any question, choose its answer type, and arrange the order.</p></div><span>↕ Drag or use arrows to reorder</span></header>
            <div className="survey-builder-questions">
              {survey.questions.map((question, index) => <article key={question.id || index} className="survey-builder-question" draggable={canEdit} onDragStart={event => event.dataTransfer.setData('text/plain', String(index))} onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); moveQuestion(Number(event.dataTransfer.getData('text/plain')), index); }}>
                <div className="survey-question-number">{index + 1}</div>
                <div className="survey-question-main">
                  <div className="survey-question-title-row"><span className="survey-drag-handle" title="Drag to reorder">⠿</span><input aria-label={`Question ${index + 1} title`} maxLength={300} value={question.title} disabled={!canEdit} onChange={event => updateQuestion(index, { title: event.target.value })} placeholder="Write your question…"/>
                    <select aria-label="Question type" value={question.type} disabled={!canEdit} onChange={event => updateQuestion(index, { type: event.target.value, options: CHOICE_TYPES.has(event.target.value) ? question.options : [] })}>{QUESTION_TYPES.map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select>
                  </div>
                  <div className="survey-question-detail-row"><textarea maxLength={1000} value={question.description} disabled={!canEdit} onChange={event => updateQuestion(index, { description: event.target.value })} placeholder="Optional question description"/>
                    <label className="survey-builder-required"><input type="checkbox" checked={question.required} disabled={!canEdit} onChange={event => updateQuestion(index, { required: event.target.checked })}/> Required</label>
                    {CHOICE_TYPES.has(question.type) && <label className="survey-builder-required"><input type="checkbox" checked={question.allow_other} disabled={!canEdit} onChange={event => updateQuestion(index, { allow_other: event.target.checked })}/> Allow Other</label>}
                  </div>
                  {CHOICE_TYPES.has(question.type) && <div className="survey-builder-options">
                    {question.options.map((option, optionIndex) => <div key={`${question.id}-${optionIndex}`}>
                      <span>{optionIndex + 1}</span><input maxLength={200} value={option} disabled={!canEdit} onChange={event => updateQuestion(index, { options: question.options.map((value, i) => i === optionIndex ? event.target.value : value) })} placeholder="Write an answer option"/>
                      <button type="button" aria-label="Move option up" disabled={!canEdit || optionIndex === 0} onClick={() => moveOption(index, optionIndex, -1)}>↑</button>
                      <button type="button" aria-label="Move option down" disabled={!canEdit || optionIndex === question.options.length - 1} onClick={() => moveOption(index, optionIndex, 1)}>↓</button>
                      <button type="button" aria-label="Delete option" disabled={!canEdit} onClick={() => updateQuestion(index, { options: question.options.filter((_, i) => i !== optionIndex) })}>×</button>
                    </div>)}
                    {canEdit && <button type="button" className="survey-add-option" onClick={() => updateQuestion(index, { options: [...question.options, ''] })}>＋ Add Answer Option</button>}
                  </div>}
                  <div className="survey-question-actions">
                    <button type="button" disabled={!canEdit || index === 0} onClick={() => moveQuestion(index, index - 1)} aria-label="Move question up">↑ Move up</button>
                    <button type="button" disabled={!canEdit || index === survey.questions.length - 1} onClick={() => moveQuestion(index, index + 1)} aria-label="Move question down">↓ Move down</button>
                    <button type="button" disabled={!canEdit} onClick={() => setSurvey(current => ({ ...current, questions: [...current.questions.slice(0, index + 1), { ...question, id: makeId(), options: [...question.options] }, ...current.questions.slice(index + 1)] }))}>▢ Duplicate</button>
                    <button type="button" className="danger" disabled={!canEdit} onClick={() => setSurvey(current => ({ ...current, questions: current.questions.filter((_, i) => i !== index) }))}>⌫ Delete</button>
                  </div>
                </div>
              </article>)}
              {!survey.questions.length && <p className="survey-empty">Start from scratch by adding a question, or choose a template above.</p>}
              {canEdit && <button type="button" className="survey-add-question" onClick={() => setSurvey(current => ({ ...current, questions: [...current.questions, newQuestion()] }))}>＋ Add New Question</button>}
            </div>
          </section>
        </div>
        <aside className={`survey-builder-preview ${previewMode}`}>
          <header><div><h2>◉ Customer Form Preview</h2><small>Live preview · same customer form</small></div>
            <div className="survey-preview-controls"><button type="button" className={previewMode === 'desktop' ? 'active' : ''} onClick={() => setPreviewMode('desktop')} aria-label="Desktop preview">▭</button><button type="button" className={previewMode === 'mobile' ? 'active' : ''} onClick={() => setPreviewMode('mobile')} aria-label="Mobile preview">▯</button></div>
          </header>
          {previewVisible ? <div className="survey-live-preview-frame"><CustomerSurveyForm survey={previewSurvey} invitationText="" preview/></div> : <p>Live preview is hidden.</p>}
        </aside>
      </div>
      <div className="survey-builder-actions">
        <button type="button" className="secondary" disabled={!canEdit || saving} onClick={() => save('DRAFT')}>▣ Save as Draft</button>
        <button type="button" className="secondary" onClick={() => { setPreviewVisible(true); document.querySelector('.survey-builder-preview')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>◉ Preview Survey</button>
        <button type="button" className="secondary" disabled={!canEdit || saving || !surveyId} onClick={duplicateSurvey}>▢ Duplicate Survey</button>
        <button type="button" className="secondary" disabled={!canEdit || saving || survey.status !== 'PUBLISHED'} onClick={generateQr}>▦ Generate QR</button>
        <button type="button" className="secondary" disabled={!canEdit || survey.status !== 'PUBLISHED'} onClick={copyLink}>⧉ Copy Survey Link</button>
        <button type="button" className="secondary" onClick={() => navigate('/surveys/manage')}>Cancel</button>
        <button type="button" className="primary" disabled={!canEdit || saving} onClick={() => save('PUBLISHED')}>🚀 Publish Survey</button>
      </div>
    </>}
    {qr && <div className="survey-modal-overlay" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setQr(null); }}>
      <section className="survey-qr-modal" role="dialog" aria-modal="true" aria-labelledby="survey-qr-title"><button type="button" className="survey-modal-close" onClick={() => setQr(null)} aria-label="Close QR">×</button><h2 id="survey-qr-title">Survey QR Code</h2><p>Only customers with access to the selected published survey can submit responses.</p><img src={qr.qr} alt="Survey QR code"/><input readOnly value={qr.url}/><button type="button" className="primary" onClick={async () => { try { await navigator.clipboard.writeText(qr.url); setMessage('Survey URL copied.'); } catch (copyError) { setError(copyError.message); } }}>Copy Link</button></section>
    </div>}
  </div>;
}

function ManageSurveys({ api, role }) {
  const { surveys, error, loading, refresh } = useSurveyList(api);
  const [filter, setFilter] = useState('ALL');
  const [actionError, setActionError] = useState('');
  const [homepageError, setHomepageError] = useState('');
  const [homepageMessage, setHomepageMessage] = useState('');
  const [homepage, setHomepage] = useState(null);
  const [homepageBusy, setHomepageBusy] = useState(false);
  const [confirmSurvey, setConfirmSurvey] = useState(null);
  const [previewSurvey, setPreviewSurvey] = useState(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const navigate = useNavigate();
  const filtered = filter === 'ALL' ? surveys : surveys.filter(survey => survey.status === filter);
  const homepageSurveyId = Number(homepage?.homepage_survey_id) || null;

  useEffect(() => {
    let active = true;
    api('/admin/homepage-feedback')
      .then(value => { if (active) setHomepage(value); })
      .catch(requestError => { if (active) setHomepageError(requestError.message); });
    return () => { active = false; };
  }, [api]);

  async function refreshHomepage() {
    const value = await api('/admin/homepage-feedback');
    setHomepage(value);
    setHomepageError('');
    return value;
  }

  async function setStatus(survey, status) {
    setActionError('');
    try {
      await api(`/surveys/${survey.id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) });
      await Promise.all([refresh(), refreshHomepage()]);
    }
    catch (requestError) { setActionError(requestError.message); }
  }
  async function duplicate(survey) {
    try { const copy = await api(`/surveys/${survey.id}/duplicate`, { method: 'POST' }); navigate(`/surveys/${copy.id}/edit`); }
    catch (requestError) { setActionError(requestError.message); }
  }

  async function publishOnHomepage() {
    if (!confirmSurvey) return;
    setHomepageBusy(true);
    setHomepageError('');
    setHomepageMessage('');
    try {
      const replacing = homepage?.homepage_feedback_type === 'SURVEY'
        && homepageSurveyId !== Number(confirmSurvey.id);
      const result = await api('/admin/homepage-feedback', {
        method: 'PUT',
        body: JSON.stringify({ survey_id: confirmSurvey.id, replace_current: replacing })
      });
      setHomepage(result);
      setConfirmSurvey(null);
      setHomepageMessage(`${confirmSurvey.title} is now published in the homepage Google Review section.`);
      await refresh();
    } catch (requestError) {
      setHomepageError(requestError.message);
      try { await refreshHomepage(); } catch (refreshError) { setHomepageError(refreshError.message); }
    } finally { setHomepageBusy(false); }
  }

  async function removeFromHomepage() {
    if (!window.confirm('Remove the survey from the homepage and restore the saved Google Review section?')) return;
    setHomepageBusy(true);
    setHomepageError('');
    setHomepageMessage('');
    try {
      const result = await api('/admin/homepage-feedback', { method: 'DELETE' });
      setHomepage(result);
      setHomepageMessage('The original Google Review section has been restored.');
      await refresh();
    } catch (requestError) {
      setHomepageError(requestError.message);
    } finally { setHomepageBusy(false); }
  }

  async function previewOnHomepage(survey) {
    setPreviewBusy(true);
    setHomepageError('');
    try { setPreviewSurvey(await api(`/surveys/${survey.id}`)); }
    catch (requestError) { setHomepageError(requestError.message); }
    finally { setPreviewBusy(false); }
  }

  const currentHomepageContent = homepage?.homepage_feedback_type === 'SURVEY'
    ? homepage.survey
    : null;

  return <div className="survey-center-page">
    <AdminPageHeading title="Manage Surveys" description="Edit, publish, pause or archive customer surveys." action={role === 'ADMIN' && <div className="survey-manage-heading-actions"><button type="button" className="secondary survey-create-link" onClick={() => window.open('/', '_blank', 'noopener,noreferrer')}>Preview Homepage</button><Link className="primary survey-create-link" to="/surveys/create">＋ Create Survey</Link></div>}/>
    {error && <p className="error admin-page-message" role="alert">{error}</p>}
    {actionError && <p className="error admin-page-message" role="alert">{actionError}</p>}
    {homepageError && <p className="error admin-page-message" role="alert">{homepageError}</p>}
    {homepageMessage && <p className="notice admin-page-message" role="status">{homepageMessage}</p>}
    {homepage && <section className="homepage-current-status">
      <div><small>HOMEPAGE · GOOGLE REVIEW SECTION</small><strong>{currentHomepageContent?.title || 'Google Review section'}</strong>
        <span>{currentHomepageContent ? 'A published survey currently replaces the Google Review content.' : 'The original Google Review section is currently displayed.'}</span></div>
      <span className={`homepage-status-badge${currentHomepageContent ? ' active' : ''}`}>{currentHomepageContent ? 'Homepage Published' : 'Google Review Active'}</span>
      {currentHomepageContent && role === 'ADMIN' && <button type="button" className="secondary" disabled={homepageBusy} onClick={removeFromHomepage}>{homepageBusy ? 'Please wait…' : 'Remove from Homepage'}</button>}
    </section>}
    <div className="survey-list-filters">{['ALL','DRAFT','PUBLISHED','PAUSED','COMPLETED','ARCHIVED'].map(status => <button type="button" key={status} className={filter === status ? 'active' : ''} onClick={() => setFilter(status)}>{status === 'ALL' ? 'All' : status[0] + status.slice(1).toLowerCase()}</button>)}</div>
    {loading ? <p className="survey-empty">Loading surveys…</p> : filtered.length ? <div className="survey-list">
      {filtered.map(survey => <article key={survey.id}>
        {(() => {
          const onHomepage = homepageSurveyId === Number(survey.id);
          const eligible = isHomepageEligible(survey);
          return <>
        <div className="survey-list-status"><i className={`status-${survey.status.toLowerCase()}`}/><span>{survey.status}</span><span className={`homepage-status-badge${onHomepage ? ' active' : ''}`}>{onHomepage ? 'Homepage Published' : 'Not on Homepage'}</span></div>
        <div className="survey-list-main"><h2>{survey.title}</h2><p>{survey.description || 'No description added.'}</p><small>{survey.response_count} responses{survey.average_rating ? ` · ${survey.average_rating} average rating` : ''}{survey.starts_on ? ` · Starts ${survey.starts_on}` : ''}{survey.ends_on ? ` · Ends ${survey.ends_on}` : ''}</small></div>
        <div className="survey-list-actions">
          <Link to={`/surveys/${survey.id}/edit`}>Edit</Link>
          {role === 'ADMIN' && <button type="button" onClick={() => duplicate(survey)}>Duplicate</button>}
          {role === 'ADMIN' && survey.status === 'DRAFT' && <button type="button" onClick={() => navigate(`/surveys/${survey.id}/edit`)}>Publish…</button>}
          {role === 'ADMIN' && survey.status === 'PUBLISHED' && <button type="button" onClick={() => setStatus(survey, 'PAUSED')}>Pause</button>}
          {role === 'ADMIN' && survey.status === 'PAUSED' && <button type="button" onClick={() => setStatus(survey, 'PUBLISHED')}>Resume</button>}
          {role === 'ADMIN' && !['ARCHIVED','COMPLETED'].includes(survey.status) && <button type="button" onClick={() => setStatus(survey, 'ARCHIVED')}>Archive</button>}
          {role === 'ADMIN' && eligible && <button type="button" disabled={previewBusy} onClick={() => previewOnHomepage(survey)}>Preview on Homepage</button>}
          {role === 'ADMIN' && eligible && !onHomepage && <button type="button" className="homepage-publish-action" disabled={homepageBusy || !homepage} onClick={() => setConfirmSurvey(survey)}>
            {currentHomepageContent ? 'Replace Current Homepage Survey' : 'Publish on Homepage'}
          </button>}
          {role === 'ADMIN' && onHomepage && <button type="button" disabled={homepageBusy || !homepage} onClick={removeFromHomepage}>Remove from Homepage</button>}
        </div>
          </>;
        })()}
      </article>)}
    </div> : <p className="survey-empty">No surveys match this filter.</p>}
    {confirmSurvey && <div className="survey-modal-overlay" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget && !homepageBusy) setConfirmSurvey(null); }}>
      <section className="homepage-publish-modal" role="dialog" aria-modal="true" aria-labelledby="homepage-publish-title">
        <button type="button" className="survey-modal-close" disabled={homepageBusy} onClick={() => setConfirmSurvey(null)} aria-label="Close publish confirmation">×</button>
        <span className="homepage-modal-eyebrow">HOMEPAGE PUBLISHING</span>
        <h2 id="homepage-publish-title">{currentHomepageContent ? 'Replace Homepage Survey?' : 'Publish Survey on Homepage?'}</h2>
        <dl>
          <div><dt>Survey</dt><dd>{confirmSurvey.title}</dd></div>
          <div><dt>Status</dt><dd>{confirmSurvey.status}</dd></div>
          <div><dt>Destination</dt><dd>Homepage Google Review section</dd></div>
          <div><dt>Current content</dt><dd>{currentHomepageContent
            ? `${currentHomepageContent.title} (${currentHomepageContent.status})`
            : `Google Review section${homepage?.google_review_url ? ` · ${homepage.google_review_url}` : ''}`}</dd></div>
        </dl>
        <p>The Google Review URL and checkout feedback settings will be preserved. Existing survey responses will not be changed.</p>
        <div className="homepage-modal-actions">
          <button type="button" className="secondary" disabled={homepageBusy} onClick={() => setConfirmSurvey(null)}>Cancel</button>
          <button type="button" className="primary" disabled={homepageBusy} onClick={publishOnHomepage}>
            {homepageBusy ? 'Publishing…' : currentHomepageContent ? 'Replace Current Homepage Survey' : 'Publish on Homepage'}
          </button>
        </div>
      </section>
    </div>}
    {previewSurvey && <div className="survey-modal-overlay" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setPreviewSurvey(null); }}>
      <section className="homepage-preview-modal" role="dialog" aria-modal="true" aria-labelledby="homepage-preview-title">
        <button type="button" className="survey-modal-close" onClick={() => setPreviewSurvey(null)} aria-label="Close homepage preview">×</button>
        <div className="homepage-preview-card">
          <div className="homepage-preview-brand"><img src={previewSurvey.logo_url || '/logo.png'} alt="The Elevene 11 Cafe"/><span>The Elevene 11 Cafe</span></div>
          <span className="homepage-preview-label">GUEST FEEDBACK · HOMEPAGE</span>
          <h2 id="homepage-preview-title">{previewSurvey.title}</h2>
          <p>{previewSurvey.description || 'We would love to hear about your visit.'}</p>
          <div className="homepage-preview-questions">{previewSurvey.questions.slice(0, 3).map((question, index) => <div key={question.id}><b>{String(index + 1).padStart(2, '0')}</b><span>{question.title}</span><small>{question.type.replaceAll('_', ' ')}</small></div>)}</div>
          <span className="homepage-preview-start">Start Survey <span aria-hidden="true">↗</span></span>
        </div>
        <p className="homepage-preview-note">Preview only. The live Start Survey link opens the published form.</p>
      </section>
    </div>}
  </div>;
}

function SurveySettings({ api, role }) {
  const [settings, setSettings] = useState(null);
  const [published, setPublished] = useState([]);
  const [previewSurvey, setPreviewSurvey] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const canEdit = role === 'ADMIN';
  useEffect(() => {
    let active = true;
    Promise.all([api('/survey-settings'), api('/surveys')]).then(([value, surveys]) => {
      if (!active) return;
      setSettings(value);
      setPublished(surveys.filter(survey => survey.status === 'PUBLISHED'));
    }).catch(requestError => { if (active) setError(requestError.message); });
    return () => { active = false; };
  }, [api]);
  function update(field, value) { setSettings(current => ({ ...current, [field]: value })); }
  const warning = settings?.feedback_enabled && (
    settings.feedback_mode === 'GOOGLE_REVIEW'
      ? !settings.google_review_enabled || !settings.google_review_url
        ? 'Google Review Form is selected but its URL is not configured or Google Review is disabled. No custom survey will be shown instead.'
        : ''
      : !published.some(survey => String(survey.id) === String(settings.selected_survey_id))
        ? 'Cafe Custom Survey Form is selected but no published survey is selected. Google Review will not be shown instead.'
        : ''
  );
  async function save(event) {
    event.preventDefault();
    if (!settings) return;
    setSaving(true); setError(''); setMessage('');
    try { await api('/survey-settings', { method: 'PUT', body: JSON.stringify(settings) }); setMessage('Feedback form settings saved.'); }
    catch (requestError) { setError(requestError.message); }
    finally { setSaving(false); }
  }
  async function preview() {
    setError('');
    if (settings?.feedback_mode === 'GOOGLE_REVIEW') {
      if (!settings.google_review_enabled || !settings.google_review_url) {
        setError('Configure and enable the Google Review URL before previewing it.');
        return;
      }
      let url;
      try { url = new URL(settings.google_review_url); }
      catch { setError('Enter a valid Google Review URL before previewing it.'); return; }
      const validHost = url.protocol === 'https:' && (
        url.hostname === 'g.page'
        || url.hostname === 'maps.app.goo.gl'
        || url.hostname === 'search.google.com' && url.pathname.startsWith('/local/writereview')
        || url.hostname === 'www.google.com' && (url.pathname === '/maps' || url.pathname.startsWith('/maps/'))
      );
      if (!validHost) {
        setError('Enter a valid Google Review URL before previewing it.');
        return;
      }
      window.open(url.href, '_blank', 'noopener,noreferrer');
    } else if (settings?.feedback_mode === 'CUSTOM_SURVEY') {
      const selected = published.find(survey => String(survey.id) === String(settings.selected_survey_id));
      if (!selected) {
        setError('Select a published survey before previewing it.');
        return;
      }
      try { setPreviewSurvey(await api(`/surveys/${selected.id}`)); }
      catch (requestError) { setError(requestError.message); }
    }
  }
  if (!settings) return <p className="survey-loading">Loading feedback settings…</p>;
  return <div className="survey-center-page">
    <AdminPageHeading title="Google Review Settings" description="Select exactly one customer feedback form and configure when it is offered."/>
    {error && <p className="error admin-page-message" role="alert">{error}</p>}
    {message && <p className="notice admin-page-message" role="status">{message}</p>}
    <form onSubmit={save} className="survey-settings-form">
      <section className="survey-selection-panel">
        <div className="survey-panel-heading"><span>⚙</span><div><h2>Customer Feedback Form Selection</h2><p>Customers see only the saved selection.</p></div></div>
        <div className="survey-selection-options" role="radiogroup" aria-label="Customer feedback form">
          <label className={`survey-selection-card${settings.feedback_mode === 'GOOGLE_REVIEW' ? ' selected' : ''}`}><input type="radio" name="feedback-mode" value="GOOGLE_REVIEW" checked={settings.feedback_mode === 'GOOGLE_REVIEW'} disabled={!canEdit} onChange={() => update('feedback_mode','GOOGLE_REVIEW')}/><span className="survey-option-icon google">G</span><b>Google Review Form</b><small>Open the configured Google Review page only.</small>{settings.feedback_mode === 'GOOGLE_REVIEW' && <em>✓ Currently Selected</em>}</label>
          <label className={`survey-selection-card${settings.feedback_mode === 'CUSTOM_SURVEY' ? ' selected' : ''}`}><input type="radio" name="feedback-mode" value="CUSTOM_SURVEY" checked={settings.feedback_mode === 'CUSTOM_SURVEY'} disabled={!canEdit} onChange={() => update('feedback_mode','CUSTOM_SURVEY')}/><span className="survey-option-icon custom">✓</span><b>Cafe Custom Survey Form</b><small>Open only the selected published cafe survey.</small>{settings.feedback_mode === 'CUSTOM_SURVEY' && <em>✓ Currently Selected</em>}</label>
        </div>
        <div className="survey-settings-fields">
          <label className="survey-setting-switch"><input type="checkbox" checked={settings.feedback_enabled} disabled={!canEdit} onChange={event => update('feedback_enabled',event.target.checked)}/> Enable customer feedback collection</label>
          {settings.feedback_mode === 'GOOGLE_REVIEW' ? <>
            <label>Google Review URL<input type="url" value={settings.google_review_url || ''} disabled={!canEdit} onChange={event => update('google_review_url',event.target.value)} placeholder="https://g.page/r/your-cafe/review"/></label>
            <label className="survey-setting-switch"><input type="checkbox" checked={settings.google_review_enabled} disabled={!canEdit} onChange={event => update('google_review_enabled',event.target.checked)}/> Enable Google Review invitation</label>
          </> : <label>Selected published survey<select value={settings.selected_survey_id || ''} disabled={!canEdit} onChange={event => update('selected_survey_id',event.target.value || null)}><option value="">Choose a published survey</option>{published.map(survey => <option value={survey.id} key={survey.id}>{survey.title}</option>)}</select></label>}
          <label>Review / Invitation Text<textarea maxLength={500} value={settings.invitation_text || ''} disabled={!canEdit} onChange={event => update('invitation_text',event.target.value)}/></label>
        </div>
        {warning && <p className="survey-warning" role="status">⚠ {warning}</p>}
      </section>
      <section className="survey-trigger-panel">
        <header><h2>Survey Trigger Settings</h2><p>Choose when and how customers may reach the selected feedback form.</p></header>
        <div className="survey-trigger-options">
          {[
            ['after_order_acceptance','After order acceptance'],
            ['after_order_delivery','After order delivery'],
            ['after_final_bill','After final bill generation'],
            ['after_session_closure','After session closure'],
            ['through_table_qr','Through table QR'],
            ['through_direct_link','Through a direct shareable link']
          ].map(([key,label]) => <label key={key}><input type="checkbox" checked={settings[key]} disabled={!canEdit} onChange={event => update(key,event.target.checked)}/>{label}</label>)}
        </div>
      </section>
      <div className="survey-settings-actions"><button type="button" className="secondary" onClick={preview}>Preview Selected Form</button>{canEdit && <button className="primary" disabled={saving}>{saving ? 'Saving…' : 'Save Selection'}</button>}</div>
    </form>
    {previewSurvey && <div className="survey-modal-overlay" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setPreviewSurvey(null); }}>
      <section className="survey-settings-preview" role="dialog" aria-modal="true" aria-label="Selected customer survey preview">
        <button type="button" className="survey-modal-close" onClick={() => setPreviewSurvey(null)} aria-label="Close survey preview">×</button>
        <CustomerSurveyForm survey={previewSurvey} preview/>
      </section>
    </div>}
  </div>;
}

function SurveyResponses({ api, role }) {
  const { surveys } = useSurveyList(api);
  const [filters, setFilters] = useState({ survey_id: '', search: '', from: '', to: '', rating: '', table: '' });
  const [responses, setResponses] = useState([]);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [notes, setNotes] = useState({});
  const [search, setSearch] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setFilters(current => ({ ...current, search })), 250);
    return () => clearTimeout(timer);
  }, [search]);
  useEffect(() => {
    let active = true;
    const params = new URLSearchParams(Object.entries(filters).filter(([,value]) => value));
    api(`/surveys/responses?${params}`).then(rows => { if (active) { setResponses(rows); setNotes(Object.fromEntries(rows.map(row => [row.id,row.internal_note || '']))); setError(''); } })
      .catch(requestError => { if (active) setError(requestError.message); });
    return () => { active = false; };
  }, [api, filters]);
  async function saveNote(response) {
    setBusyId(response.id); setError('');
    try { await api(`/surveys/responses/${response.id}/note`, { method: 'PATCH', body: JSON.stringify({ internal_note: notes[response.id] || '' }) }); }
    catch (requestError) { setError(requestError.message); }
    finally { setBusyId(null); }
  }
  async function exportCsv() {
    const base = (import.meta.env.VITE_API_URL || '/api').replace(/\/+$/, '');
    const query = new URLSearchParams(Object.entries(filters).filter(([, value]) => value));
    try {
      const response = await fetch(`${base}/surveys/responses/export.csv?${query}`, { headers: { Authorization: `Bearer ${localStorage.getItem('token') || ''}` } });
      if (!response.ok) {
        let message = `CSV export failed (${response.status})`;
        try {
          const payload = await response.json();
          message = payload.error || message;
        } catch (parseError) {
          message = `${message}: ${parseError.message}`;
        }
        setError(message);
        return;
      }
      const blob = await response.blob(), url = URL.createObjectURL(blob), link = document.createElement('a');
      link.href = url; link.download = 'survey-responses.csv'; link.click(); URL.revokeObjectURL(url);
    } catch (requestError) {
      setError(`CSV export failed: ${requestError.message}`);
    }
  }
  const updateFilter = (key, value) => setFilters(current => ({ ...current, [key]: value }));
  return <div className="survey-center-page">
    <AdminPageHeading title="Survey Responses" description="Review customer answers, filter feedback and add private internal notes." action={<button className="secondary" type="button" disabled={!surveys.length} onClick={exportCsv}>↓ Export CSV</button>}/>
    {error && <p className="error admin-page-message" role="alert">{error}</p>}
    <div className="survey-response-filters">
      <input aria-label="Search responses" placeholder="Search survey, session or order…" value={search} onChange={event => setSearch(event.target.value)}/>
      <select aria-label="Filter by survey" value={filters.survey_id} onChange={event => updateFilter('survey_id',event.target.value)}><option value="">All surveys</option>{surveys.map(survey => <option key={survey.id} value={survey.id}>{survey.title}</option>)}</select>
      <input aria-label="Filter from date" type="date" value={filters.from} onChange={event => updateFilter('from',event.target.value)}/>
      <input aria-label="Filter to date" type="date" value={filters.to} onChange={event => updateFilter('to',event.target.value)}/>
      <select aria-label="Filter by rating" value={filters.rating} onChange={event => updateFilter('rating',event.target.value)}><option value="">All ratings</option>{[1,2,3,4,5].map(rating => <option value={rating} key={rating}>{rating} ★</option>)}</select>
      <input aria-label="Filter by table" placeholder="Table number" value={filters.table} onChange={event => updateFilter('table',event.target.value)}/>
    </div>
    {responses.length ? <div className="survey-response-cards">{responses.map(response => <article key={response.id}>
      <header><div><b>{response.survey_title}</b><small>{new Date(response.submitted_at).toLocaleString()} · {response.table_name || 'Direct link'} · Session {response.session_id || '—'} · Order {response.order_id || '—'}</small></div><strong>{response.overall_rating ? `${response.overall_rating} ★` : 'No rating'}</strong></header>
      <dl>{response.answers.map(answer => <div key={answer.id}><dt>{answer.question_title}</dt><dd>{Array.isArray(answer.answer) ? answer.answer.join(', ') : typeof answer.answer === 'object' ? JSON.stringify(answer.answer) : String(answer.answer)}</dd></div>)}</dl>
      {role === 'ADMIN' && <><label className="survey-note">Internal note<textarea maxLength={2000} value={notes[response.id] || ''} onChange={event => setNotes(current => ({ ...current, [response.id]: event.target.value }))}/></label>
        <button className="secondary" type="button" disabled={busyId === response.id} onClick={() => saveNote(response)}>{busyId === response.id ? 'Saving…' : 'Save Internal Note'}</button></>}
    </article>)}</div> : <p className="survey-empty">No responses match these filters.</p>}
  </div>;
}

function FeedbackAnalytics({ api }) {
  const { surveys } = useSurveyList(api);
  const [days, setDays] = useState('30');
  const [surveyId, setSurveyId] = useState('');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({ days });
    if (surveyId) params.set('survey_id',surveyId);
    api(`/surveys/analytics?${params}`).then(result => { if (active) setData(result); })
      .catch(requestError => { if (active) setError(requestError.message); });
    return () => { active = false; };
  }, [api, days, surveyId]);
  return <div className="survey-center-page">
    <AdminPageHeading title="Feedback Analytics" description="Question-level insights calculated from saved customer responses."/>
    {error && <p className="error admin-page-message" role="alert">{error}</p>}
    <div className="survey-filter-toolbar"><label>Period<select value={days} onChange={event => setDays(event.target.value)}><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option><option value="365">Last 12 months</option></select></label><label>Survey<select value={surveyId} onChange={event => setSurveyId(event.target.value)}><option value="">All surveys</option>{surveys.map(survey => <option key={survey.id} value={survey.id}>{survey.title}</option>)}</select></label></div>
    <div className="survey-dashboard-stats survey-analytics-summary"><article><span>▣</span><small>Total Responses</small><b>{data?.total_responses ?? '—'}</b></article><article><span>★</span><small>Average Rating</small><b>{data?.average_rating == null ? '—' : `${data.average_rating}/5`}</b></article><article><span>☺</span><small>Positive Feedback</small><b>{data?.positive_percent == null ? '—' : `${data.positive_percent}%`}</b></article><article><span>☹</span><small>Needs Improvement</small><b>{data?.negative_percent == null ? '—' : `${data.negative_percent}%`}</b></article></div>
    <section className="survey-center-card"><header><div><h2>Rating Distribution</h2><p>Ratings from actual customer responses.</p></div></header>
      <div className="survey-analytics-chart">{[1,2,3,4,5].map(rating => { const count = data?.rating_distribution?.find(item => item.rating === rating)?.count || 0; const max = Math.max(1,...(data?.rating_distribution || []).map(item => item.count)); return <div key={rating}><span>{rating} ★</span><i><b style={{ height: `${count / max * 100}%` }}/></i><small>{count}</small></div>; })}</div>
    </section>
    <section className="survey-center-card survey-question-analytics"><header><div><h2>Question-wise Insights</h2><p>Ratings, choices and customer answers grouped by saved question.</p></div></header>
      {data?.question_analytics?.length ? data.question_analytics.map(question => <article key={question.title}><div><b>{question.title}</b><small>{question.count} answer(s){question.average != null ? ` · ${question.average} average rating` : ''}</small></div><div className="survey-insight-values">{Object.entries(question.values).sort((a,b)=>b[1]-a[1]).slice(0,6).map(([value,count])=><span key={value}>{value}: <b>{count}</b></span>)}</div></article>) : <p className="survey-empty">No question responses in this period.</p>}
    </section>
  </div>;
}

export default function SurveyCenter({ api, role }) {
  const location = useLocation();
  const path = location.pathname.replace(/^\/surveys\/?/, '');
  const segment = path.split('/')[0] || 'dashboard';
  const surveyId = segment === 'create' ? null : path.match(/^(\d+)\/edit$/)?.[1] || null;
  if (segment === 'create' || surveyId) return <SurveyBuilder api={api} role={role} surveyId={surveyId}/>;
  if (segment === 'manage') return <ManageSurveys api={api} role={role}/>;
  if (segment === 'responses') return <SurveyResponses api={api} role={role}/>;
  if (segment === 'google-settings') return <SurveySettings api={api} role={role}/>;
  if (segment === 'analytics') return <FeedbackAnalytics api={api}/>;
  return <SurveyDashboard api={api}/>;
}
