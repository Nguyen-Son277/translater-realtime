import { ArrowLeft, AudioLines, Check, ChevronUp, Copy, Link2, Mic, MicOff, ShieldCheck, Wifi, WifiOff, X } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, LANGUAGES } from '../api';
import { useMicrophone } from '../useMicrophone';
import { invitationWarning } from '../remote';
import { EmptyConversation, Modal } from '../components';
import { conversationView } from '../captions';
import { renderTree } from '../render-tree.jsx';
import { roomReduce } from '../web-core.js';
import { useRoom } from '../useRoom';
import { useI18n, LanguageSelector } from '../i18n';

function Message({ message, language, room, onRetry, onAssign }) {
  const { t, formatLocale, localizeError } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const action = async callback => { setBusy(true); setError(''); try { await callback(); } catch (err) { setError(err.message); } finally { setBusy(false); } };
  const member = room.members.find(member => member.side === message.speaker);
  const speaker = member?.name || member?.username;
  const speakerLabel = message.speaker ? t('room.speakerLabel', { speaker: message.speaker }) + (room.mode === 'remote' && speaker ? ' · ' + speaker : '') : t('room.unknownSpeaker');
  const otherSide = message.speaker === 'A' ? 'B' : 'A';
  const tree = roomReduce('messageView', {
    message, language, speakerLabel, busy,
    canSwapSpeaker: room.mode === 'shared' && Boolean(message.speaker),
    time: new Date(message.created_at).toLocaleTimeString(formatLocale, { hour: '2-digit', minute: '2-digit' }),
    targetShort: LANGUAGES[message.target_language]?.short,
    names: { A: LANGUAGES[room.language_a]?.name, B: LANGUAGES[room.language_b]?.name },
    labels: { translating: t('room.translating'), translationError: message.status === 'error' ? localizeError(message.error_code) || t('room.translateErrorFallback') : '', retry: t('common.retry'), chooseSpeaker: t('room.chooseSpeaker'), swapSpeaker: t('room.swapSpeaker', { side: otherSide }) },
    error: error && localizeError(error),
  });
  return renderTree(tree, 0, { retry: () => action(() => onRetry(message.id)), A: () => action(() => onAssign(message.id, 'A')), B: () => action(() => onAssign(message.id, 'B')), swap: () => action(() => onAssign(message.id, otherSide)) });
}

function ConversationPanel({ side, room, messages, partials, onRetry, onAssign, hasMore, loadOlder, shared }) {
  const { t, localizeError } = useI18n();
  const language = side === 'A' ? room.language_a : room.language_b;
  const scroll = useRef(null);
  const lastSequence = useRef(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const nearBottom = useRef(true);
  const count = messages.length;
  const last = messages.at(-1);
  useEffect(() => {
    const element = scroll.current;
    if (element && (nearBottom.current || lastSequence.current === null)) element.scrollTop = element.scrollHeight;
    lastSequence.current = last?.sequence ?? null;
  }, [count, last?.id, last?.version, partials]);
  const older = async () => {
    if (loadingOlder) return;
    setLoadingOlder(true); setHistoryError('');
    const previousHeight = scroll.current.scrollHeight;
    const previousTop = scroll.current.scrollTop;
    try {
      await loadOlder();
      requestAnimationFrame(() => { if (scroll.current) scroll.current.scrollTop = previousTop + scroll.current.scrollHeight - previousHeight; });
    } catch (err) { setHistoryError(err.message); }
    finally { setLoadingOlder(false); }
  };
  return <section className={`conversation-panel panel-${side.toLowerCase()} ${shared ? 'shared-panel' : 'remote-panel'}`} aria-label={shared ? t('room.sharedPanelAria') : t('room.remotePanelAria', { side })}>
    <div className="conversation-feed" ref={scroll} role="log" aria-label={shared ? t('room.sharedLogAria') : t('room.remoteLogAria', { side })} onScroll={() => { const el = scroll.current; nearBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }}>
      {hasMore && <button className="load-older" onClick={older} disabled={loadingOlder}><ChevronUp size={14} />{loadingOlder ? t('room.loadingOlder') : t('room.viewOlder')}</button>}
      {historyError && <p className="conversation-error">{localizeError(historyError)}</p>}
      {!messages.length && !Object.keys(partials).length && <EmptyConversation language={language} compact={shared} />}
      {messages.map(message => <Message key={message.id} message={message} language={language} room={room} onRetry={onRetry} onAssign={onAssign} />)}
      {Object.values(partials).map(partial => {
        const source = partial.speaker === 'A' ? room.language_a : partial.speaker === 'B' ? room.language_b : undefined;
        const target = partial.speaker === 'A' ? room.language_b : room.language_a;
        return <div className="partial-message" key={partial.turn_id || partial.segment_id}>
          <span><AudioLines size={13} /> {partial.speaker ? t('room.speakerLabel', { speaker: partial.speaker }) + ' · ' : ''}
            {t(partial.phase === 'finalizing' ? 'room.finalizing' : 'room.listening')}</span>
          <p lang={source}>{partial.text}</p>
          {partial.translation && <div className="message-translation"><span className="translation-tag">{t(partial.streaming ? 'room.translating' : 'room.draft')} · {LANGUAGES[target]?.short}</span><p lang={target}>{partial.translation}</p></div>}
        </div>;
      })}
    </div>
  </section>;
}

function InviteModal({ invite, onClose }) {
  const { t, localizeError } = useI18n();
  const [copied, setCopied] = useState(false);
  const input = useRef(null);
  const url = invite.token ? `${window.location.origin}/join#token=${invite.token}` : '';
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); setCopied(true); }
    catch { input.current?.select(); setCopied(false); }
  };
  return <Modal title={t('room.inviteTitle')} onClose={onClose} className="invite-modal">
    {invitationWarning(window.location) && <p className="form-error" role="note">{localizeError(invitationWarning(window.location))}</p>}
    {invite.loading ? <div className="page-loading small"><span className="spinner" /> {t('room.creatingInvite')}</div> : invite.error ? <p role="alert" className="form-error">{localizeError(invite.error)}</p> : <><p className="muted modal-intro">{t('room.inviteIntro')}</p><div className="qr-wrap"><QRCodeSVG value={url} size={188} level="M" role="img" aria-label={t('room.qrAria')} title={t('room.qrAria')} /></div><label className="field-label" htmlFor="share-url">{t('room.inviteLinkLabel')}</label><div className="copy-input"><input id="share-url" ref={input} value={url} readOnly onFocus={event => event.target.select()} /><button className="icon-btn" aria-label={t('room.copyLink')} onClick={copy}>{copied ? <Check size={18} /> : <Copy size={18} />}</button></div><p className="form-footnote">{copied ? t('room.linkCopied') : t('room.inviteFootnote')}</p></>}
  </Modal>;
}

export function RoomPage() {
  const { t, localizeError } = useI18n();
  const { roomId } = useParams();
  const navigate = useNavigate();
  const microphoneEvents = useRef(null);
  const [config, setConfig] = useState(null);
  const [invite, setInvite] = useState(null);
  const state = useRoom(roomId, event => {
    if (event.type === 'room.deleted') navigate('/', { replace: true });
    microphoneEvents.current?.(event);
  });
  const { room, connection, send, sendAudio, upsert, reconnect } = state;
  const microphone = useMicrophone({ roomId, shared: room?.mode === 'shared', send, sendAudio, reconnect });
  microphoneEvents.current = microphone.handleEvent;
  const { mic, notice, setNotice, speaker, setSpeaker, level, start: startMicrophone, stop: stopMicrophone } = microphone;

  useEffect(() => {
    let disposed = false, timer;
    const load = async () => {
      try {
        const value = await api('/config');
        if (disposed) return;
        setConfig(value);
        if (value.speech === 'loading') timer = setTimeout(load, 3000);
      } catch { if (!disposed) timer = setTimeout(load, 5000); }
    };
    load();
    return () => { disposed = true; clearTimeout(timer); };
  }, [connection]);

  const retry = async id => upsert([await api(`/rooms/${roomId}/messages/${id}/retry`, { method: 'POST' })]);
  const assign = async (id, speaker) => upsert([await api(`/rooms/${roomId}/messages/${id}/speaker`, { method: 'POST', body: { speaker } })]);
  const share = async () => {
    setInvite({ loading: true });
    try { const result = await api(`/rooms/${roomId}/invite`, { method: 'POST' }); setInvite(current => current ? { ...result, loading: false } : null); }
    catch (err) { setInvite(current => current ? { error: err.message, loading: false } : null); }
  };
  const closeInvite = useCallback(() => setInvite(null), []);

  const conversation = useMemo(() => conversationView(state.messages, state.partials, state.progress), [state.messages, state.partials, state.progress]);
  if (state.error) return <div className="page-loading"><p role="alert">{localizeError(state.error)}</p><Link className="btn btn-primary" to="/">{t('common.backHome')}</Link></div>;
  if (!room) return <div className="page-loading"><span className="spinner" /> {t('room.openingRoom')}</div>;
  const { shared, connected, listening, canSpeak, ownLanguage, otherLanguage, otherMember, statusKey } = roomReduce('peers', {
    room, connection, mic, speech: config?.speech, presence: state.presence,
  });
  const peerStatus = t(statusKey);
  const panelProps = { room, ...conversation, onRetry: retry, onAssign: assign, hasMore: state.hasMore, loadOlder: state.loadOlder, shared };
  return <main className={`room-page ${shared ? 'shared-room' : 'remote-room'}`}>
    <header className="room-header"><Link to="/" className="icon-btn room-back" aria-label={t('room.backToRooms')}><ArrowLeft size={21} /></Link><div className="room-title"><h1>{room.title}</h1><span>{LANGUAGES[room.language_a].name} <span className="pair-arrow">↔</span> {LANGUAGES[room.language_b].name}<i />{shared ? t('room.oneSharedDevice') : t('room.youArePerson', { side: room.side })}</span></div><div className={`connection-pill ${connected ? '' : 'offline'}`} role="status">{connected ? <><span />{t('room.connected')}</> : <><WifiOff size={13} />{t('room.reconnecting')}</>}</div><LanguageSelector />{shared ? <span className="member-count">{t('room.twoPeople')}</span> : room.side === 'A' && room.members.length < 2 ? <button className="btn btn-small btn-secondary" aria-label={t('room.inviteButton')} onClick={share} disabled={invite?.loading}><Link2 size={16} /><span>{t('room.inviteButton')}</span></button> : <span className="member-count">{t('room.twoPeople')}</span>}</header>
    {!connected && <div className="room-banner"><Wifi size={15} /> {t('room.bannerDisconnected')}</div>}
    {config && !config.translation_configured && <div className="room-banner warning">{t('room.bannerTranslationNotReady')}</div>}
    {!shared && room.members.length < 2 && <div className="room-banner waiting"><span className="status-dot" />{t('room.bannerWaitingPeer')}</div>}
    {!shared && <div className="room-banner remote-presence" aria-live="polite"><span>{t('room.bannerRemoteDescription', { own: LANGUAGES[ownLanguage].name, other: LANGUAGES[otherLanguage].name })}</span><span data-testid="peer-presence">{otherMember?.name || otherMember?.username || t('room.peerDefault')}: {peerStatus}</span><small>{t('room.bannerRemoteNote')}</small></div>}
    <div className="panels-layout one-panel">
      <ConversationPanel {...panelProps} side={shared ? 'A' : room.side} />
    </div>
    {notice && <div className="room-notice" role="alert"><span>{localizeError(notice)}</span><button className="icon-btn" aria-label={t('room.closeNotice')} onClick={() => setNotice('')}><X size={16} /></button></div>}
    <footer className="room-controls">{shared && <div className="speaker-switcher" role="group" aria-label={t('room.speakerModeAria')}><button type="button" className={`speaker-mode-btn mode-auto ${speaker === 'auto' ? 'active' : ''}`} aria-pressed={speaker === 'auto'} onClick={() => setSpeaker('auto')}>{t('room.speakerAuto')}</button><button type="button" className={`speaker-mode-btn mode-a ${speaker === 'A' ? 'active' : ''}`} aria-pressed={speaker === 'A'} onClick={() => setSpeaker('A')}><span className="speaker-dot" />{t('room.speakerOption', { side: 'A', language: LANGUAGES[room.language_a].name })}</button><button type="button" className={`speaker-mode-btn mode-b ${speaker === 'B' ? 'active' : ''}`} aria-pressed={speaker === 'B'} onClick={() => setSpeaker('B')}><span className="speaker-dot purple" />{t('room.speakerOption', { side: 'B', language: LANGUAGES[room.language_b].name })}</button></div>}<div className="microphone-explanation"><ShieldCheck size={17} /><span>{shared ? t('room.micShared') : t('room.micRemote')}<small>{t('room.audioNotSaved')}</small></span></div><button className={`mic-button ${listening ? 'listening' : ''} ${shared && speaker === 'A' ? 'speaker-a' : shared && speaker === 'B' ? 'speaker-b' : ''}`} disabled={(mic === 'idle' && !canSpeak) || mic === 'starting' || mic === 'stopping'} onClick={listening ? () => stopMicrophone() : () => startMicrophone()}>{mic === 'starting' || mic === 'stopping' ? <span className="spinner" /> : listening ? <MicOff size={21} /> : <Mic size={21} />}<span>{mic === 'starting' ? t('room.micStarting') : mic === 'stopping' ? t('room.micStopping') : listening ? t('room.micStop') : t('room.micStart')}</span>{listening && <span className="live-wave" style={{ '--mic-level': level.toFixed(2) }}><i /><i /><i /><i /></span>}</button><div className="microphone-hint" aria-live="polite">{listening ? <><span className="status-dot" /> {shared && speaker !== 'auto' ? t('room.micListeningLocked', { side: speaker, language: LANGUAGES[speaker === 'A' ? room.language_a : room.language_b].name }) : t('room.micListeningContinuous')}</> : config?.speech === 'loading' ? <><span className="spinner" /> {t('room.speechPreparing')}</> : config?.speech === 'error' || config?.speech === 'disabled' ? t('room.speechUnavailable') : t('room.speechPrompt')}</div></footer>
    {invite && <InviteModal invite={invite} onClose={closeInvite} />}
  </main>;
}
