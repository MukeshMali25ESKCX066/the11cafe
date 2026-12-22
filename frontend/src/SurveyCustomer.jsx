import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import './survey-customer.css';

const EMOJIS = ['😠', '🙁', '😐', '🙂', '😍'];

function setValue(setAnswers, questionId, value) {
  setAnswers(current => ({ ...current, [questionId]: value }));
}

function QuestionInput({ question, value, onChange, surveyId, disabled = false }) {
  const options = question.options || [];
  const name = `${surveyId}-${question.id}`;
  if (question.type === 'STAR_RATING_5' || question.type === 'STAR_RATING_10') {
    const count = question.type === 'STAR_RATING_10' ? 10 : 5;
    return <div className={`public-survey-ratings${count === 10 ? ' ten-stars' : ''}`} role="radiogroup" aria-label={question.title}>
      {Array.from({ length: count }, (_, index) => index + 1).map(rating => (
        <label key={rating} title={`${rating} of ${count}`}>
          <input type="radio" name={name} value={rating} required={question.required && !value} checked={Number(value) === rating} disabled={disabled} onChange={() => onChange(rating)}/>
          <span aria-hidden="true">★</span><small>{rating}</small>
        </label>
      ))}
    </div>;
  }
  if (question.type === 'EMOJI_RATING') {
    return <div className="public-survey-emojis" role="radiogroup" aria-label={question.title}>
      {EMOJIS.map((emoji, index) => <label key={emoji} title={`${index + 1} of 5`}>
        <input type="radio" name={name} value={index + 1} required={question.required && !value} checked={Number(value) === index + 1} disabled={disabled} onChange={() => onChange(index + 1)}/>
        <span>{emoji}</span>
      </label>)}
    </div>;
  }
  if (question.type === 'RECOMMENDATION') {
    return <div className="public-survey-recommendation" role="radiogroup" aria-label={question.title}>
      {Array.from({ length: 11 }, (_, index) => <label key={index}>
        <input type="radio" name={name} value={index} required={question.required && value === undefined} checked={Number(value) === index} disabled={disabled} onChange={() => onChange(index)}/>
        <span>{index}</span>
      </label>)}
      <small>Not at all likely <span>Extremely likely</span></small>
    </div>;
  }
  if (question.type === 'SHORT_TEXT' || question.type === 'LONG_TEXT') {
    const textarea = question.type === 'LONG_TEXT';
    return textarea
      ? <textarea maxLength={2000} required={question.required} disabled={disabled} value={value || ''} onChange={event => onChange(event.target.value)} placeholder="Write your answer…"/>
      : <input type="text" maxLength={200} required={question.required} disabled={disabled} value={value || ''} onChange={event => onChange(event.target.value)} placeholder="Your answer"/>;
  }
  if (question.type === 'NUMBER') {
    return <input type="number" required={question.required} disabled={disabled} value={value ?? ''} onChange={event => onChange(event.target.value)} placeholder="Enter a number"/>;
  }
  if (question.type === 'YES_NO') {
    return <div className="public-survey-choice-list">
      {['YES', 'NO'].map(choice => <label key={choice}><input type="radio" name={name} value={choice} required={question.required && !value} checked={value === choice} disabled={disabled} onChange={() => onChange(choice)}/>{choice === 'YES' ? 'Yes' : 'No'}</label>)}
    </div>;
  }
  if (question.type === 'DROPDOWN') {
    const otherValue = typeof value === 'string' && value.startsWith('OTHER:') ? value.slice(6) : '';
    const selected = otherValue ? '__OTHER__' : value || '';
    return <div className="public-survey-dropdown">
      <select required={question.required} disabled={disabled} value={selected} onChange={event => onChange(event.target.value === '__OTHER__' ? 'OTHER:' : event.target.value)}>
        <option value="">Choose an option</option>{options.map(option => <option key={option} value={option}>{option}</option>)}
        {question.allow_other && <option value="__OTHER__">Other</option>}
      </select>
      {selected === '__OTHER__' && <input type="text" required={question.required} disabled={disabled} value={otherValue} onChange={event => onChange(`OTHER:${event.target.value}`)} placeholder="Your answer"/>}
    </div>;
  }
  if (question.type === 'SINGLE_CHOICE') {
    const otherValue = typeof value === 'string' && value.startsWith('OTHER:') ? value.slice(6) : '';
    return <div className="public-survey-choice-list">
      {options.map(option => <label key={option}><input type="radio" name={name} value={option} required={question.required && !value} checked={value === option} disabled={disabled} onChange={() => onChange(option)}/>{option}</label>)}
      {question.allow_other && <label><input type="radio" name={name} value="__OTHER__" required={question.required && !value} checked={Boolean(otherValue || value === 'OTHER:')} disabled={disabled} onChange={() => onChange('OTHER:')}/>Other</label>}
      {question.allow_other && (otherValue || value === 'OTHER:') && <input type="text" required={question.required} disabled={disabled} value={otherValue} onChange={event => onChange(`OTHER:${event.target.value}`)} placeholder="Your answer"/>}
    </div>;
  }
  if (question.type === 'MULTIPLE_CHOICE') {
    const selections = Array.isArray(value) ? { selected: value, other: '' } : value || { selected: [], other: '' };
    return <div className="public-survey-choice-list">
      {options.map(option => <label key={option}><input type="checkbox" checked={selections.selected.includes(option)} disabled={disabled} onChange={event => onChange({
        ...selections, selected: event.target.checked
          ? [...selections.selected, option]
          : selections.selected.filter(selected => selected !== option)
      })}/>{option}</label>)}
      {question.allow_other && <label><input type="checkbox" checked={Boolean(selections.other)} disabled={disabled} onChange={event => onChange({ ...selections, other: event.target.checked ? ' ' : '' })}/>Other</label>}
      {question.allow_other && selections.other !== '' && <input type="text" required={question.required} disabled={disabled} value={selections.other.trimStart()} onChange={event => onChange({ ...selections, other: event.target.value })} placeholder="Your answer"/>}
    </div>;
  }
  return null;
}

export function CustomerSurveyForm({ survey, invitationText = '', onSubmit, onSkip, preview = false, busy = false, error = '', thankYou = '' }) {
  const [answers, setAnswers] = useState({});
  const background = `survey-theme-${survey.background_theme || 'mint'}`;
  return <main className={`public-survey-page ${background}`} style={{ '--survey-primary': survey.primary_color || '#08764f' }}>
    <div className="public-survey-wrap">
      <header className="public-survey-brand">
        <img src={survey.logo_url || '/logo.png'} alt="The Elevene 11 Cafe" onError={event => { event.currentTarget.src = '/logo.png'; }}/>
        <strong>The Elevene 11 Cafe</strong><span>Eat · Sip · Enjoy</span>
      </header>
      <form className="public-survey-card" onSubmit={event => { event.preventDefault(); if (!preview) onSubmit(answers); }}>
        <header className="public-survey-title">
          <span>★</span><div><h1>{survey.title}</h1>{survey.description && <p>{survey.description}</p>}</div>
        </header>
        {survey.welcome_message && <p className="public-survey-welcome">{survey.welcome_message}</p>}
        {invitationText && <p className="public-survey-invitation">{invitationText}</p>}
        <div className="public-survey-question-list">
          {(survey.questions || []).map((question, index) => (
            <fieldset className="public-survey-question" key={question.id || index}>
              <legend><span>{index + 1}.</span> {question.title}{question.required && <i> *</i>}</legend>
              {question.description && <p>{question.description}</p>}
              <QuestionInput question={question} surveyId={survey.id || 'preview'} value={answers[question.id]} onChange={value => setValue(setAnswers, question.id, value)} disabled={preview || busy}/>
            </fieldset>
          ))}
        </div>
        {error && <p className="public-survey-error" role="alert">{error}</p>}
        {thankYou && <p className="public-survey-thanks" role="status">{thankYou || survey.thank_you_message || 'Thank you for your feedback!'}</p>}
        {!thankYou && <button className="public-survey-submit" disabled={preview || busy} type="submit">{busy ? 'Submitting…' : survey.submit_button_text || 'Submit Feedback'} <span>→</span></button>}
        {!preview && onSkip && <button className="public-survey-skip" disabled={busy} type="button" onClick={onSkip}>Skip and return to menu</button>}
        {survey.thank_you_message && <footer>♡ {survey.thank_you_message}</footer>}
      </form>
    </div>
  </main>;
}

export default function SurveyCustomer({ api }) {
  const { surveyToken } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const search = location.search;
  const [survey, setSurvey] = useState(null);
  const [invitationText, setInvitationText] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [thankYou, setThankYou] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const params = new URLSearchParams(search);
  const tableToken = params.get('table_token');
  const sessionCode = params.get('session_code');
  const clientToken = params.get('client_token');
  const orderId = params.get('order_id');
  const isAcceptedOrderFlow = params.get('trigger') === 'AFTER_ORDER_ACCEPTANCE'
    && Boolean(tableToken && sessionCode && clientToken && orderId);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    api(`/survey/public/${encodeURIComponent(surveyToken)}${location.search}`)
      .then(result => {
        if (!active) return;
        setSurvey(result.survey);
        setInvitationText(result.invitation_text || '');
        setSubmitted(Boolean(result.submitted));
        if (result.submitted) setThankYou(result.survey.thank_you_message || 'Thank you for your feedback.');
      })
      .catch(requestError => { if (active) setError(requestError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [api, location.search, surveyToken]);

  useEffect(() => {
    if (!submitted) return undefined;
    if (tableToken) {
      sessionStorage.removeItem(`e11_customer_session_${tableToken}`);
      sessionStorage.removeItem(`e11_customer_cart_${tableToken}`);
    }
    navigate(tableToken ? `/customer/${tableToken}` : '/order', { replace: true });
    return undefined;
  }, [navigate, submitted, tableToken]);

  async function skip() {
    if (!isAcceptedOrderFlow || busy) return;
    setBusy(true);
    setError('');
    try {
      await api(`/customer/${encodeURIComponent(tableToken)}/orders/${encodeURIComponent(orderId)}/experience`, {
        method: 'POST',
        body: JSON.stringify({
          action: 'SKIP_FEEDBACK',
          session_code: sessionCode,
          client_token: clientToken
        })
      });
      navigate(`/customer/${tableToken}`, { replace: true });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  async function submit(answers) {
    if (!survey) return;
    setBusy(true);
    setError('');
    try {
      const params = new URLSearchParams(location.search);
      const responseScope = params.get('trigger') === 'AFTER_ORDER_ACCEPTANCE' && params.get('order_id')
        ? `order-${params.get('order_id')}`
        : params.get('session_code') || 'direct';
      const responseTokenKey = `e11_survey_response_${survey.public_token}_${responseScope}`;
      let responseToken = localStorage.getItem(responseTokenKey);
      if (!responseToken) {
        responseToken = crypto.randomUUID();
        localStorage.setItem(responseTokenKey, responseToken);
      }
      const result = await api(`/survey/public/${encodeURIComponent(surveyToken)}/responses`, {
        method: 'POST',
        body: JSON.stringify({
          response_token: responseToken,
          source: params.get('source') || 'direct',
          ...(params.get('trigger') ? {
            trigger: params.get('trigger'),
            table_token: params.get('table_token'),
            session_code: params.get('session_code'),
            client_token: params.get('client_token'),
            order_id: params.get('order_id')
          } : {}),
          answers
        })
      });
      setThankYou(result.thank_you_message || survey.thank_you_message || 'Thank you for your feedback.');
      setSubmitted(true);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <main className="public-survey-loading" role="status">Loading feedback form…</main>;
  if (error && !survey) return <main className="public-survey-loading"><img src="/logo.png" alt="The Elevene 11 Cafe"/><h1>Survey unavailable</h1><p role="alert">{error}</p></main>;
  if (!survey) return null;
  if (submitted && !thankYou) return <main className="public-survey-loading"><img src={survey.logo_url || '/logo.png'} alt="The Elevene 11 Cafe"/><h1>{survey.thank_you_message || 'Thank you for your feedback.'}</h1></main>;
  return <CustomerSurveyForm survey={survey} invitationText={invitationText} onSubmit={submit} onSkip={isAcceptedOrderFlow&&!submitted?skip:null} busy={busy} error={error} thankYou={thankYou}/>;
}
