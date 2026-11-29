import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Feedback, Icon, ManagementShell, Modal } from '../components/ManagementUI';
import CustomSelect from '../components/CustomSelect';
import SemesterCatalog from '../components/SemesterCatalog';
import SemesterReview from '../components/SemesterReview';
import SemesterExtraction, { TextCapacity } from '../components/SemesterExtraction';
import SharedClassPlans from '../components/SharedClassPlans';
import { useAuth } from '../contexts/AuthContext';
import { useSemesterPlans } from '../contexts/SemesterPlansContext';
import { useSyllabusResource } from '../hooks/useSyllabusResource';
import { MAX_APPROVED_TEXT_BYTES } from '../lib/approvedText';
import { catalogApi } from '../lib/classCatalogApi';
import { isProcessing, PLAN_STATES, syllabusError, SYLLABUS_PAGE_SIZE } from '../lib/syllabus';
import { syllabusApi } from '../lib/syllabusApi';
import { mergeReview } from '../lib/semesterReview';
import '../styles/semester-plans.css';

const periodOf = value => {
  const year = value?.year ?? value?.ano;
  const semester = value?.semester ?? value?.semestre;
  return year && semester ? `${year}.${semester}` : '';
};
const offerLabel = offer => `${offer.subject_name} · ${offer.subject_code} · Turma ${offer.class_number} · ${periodOf(offer)}`;
const empty = [];
async function loadFollowed(signal) {
  const result = await catalogApi.followed(signal);
  if (!Array.isArray(result?.items)) throw new Error('Resposta das turmas inválida.');
  return result;
}
const uploadLabels = {
  queued: 'Na fila de envio', sending: 'Preparando texto…',
  invalid: 'Arquivo inválido', failed: 'Falha no envio', uncertain: 'Envio a verificar',
};

function TextEntry({ offer }) {
  const workspace = useSemesterPlans();
  const { text } = workspace.rawText;
  const submitted = useRef(false);
  const setText = value => workspace.setRawText(current => ({ ...current, text: value }));
  const size = new TextEncoder().encode(text).length;
  return <form className="semester-raw" onSubmit={event => {
    event.preventDefault();
    if (submitted.current || !offer || !text.trim() || size > MAX_APPROVED_TEXT_BYTES) return;
    submitted.current = true;
    workspace.addText(text, offer);
    setText('');
  }}>
    <label className="semester-field">Texto do plano<textarea aria-label="Texto do plano" rows={5} value={text} onChange={event => { submitted.current = false; setText(event.target.value); }} /></label>
    <TextCapacity size={size} />
    <button type="submit" className="manage-button"
      disabled={!offer || !text.trim() || size > MAX_APPROVED_TEXT_BYTES}>Enviar texto e extrair</button>
  </form>;
}

function resolveQueuePlanState(plan, authorizations) {
  const pendingText = plan.authorizationRequired && plan.preparedTextAvailable;
  if (pendingText) {
    return authorizations[plan.id]?.busy ? 'Iniciando extração' : 'Extrair avaliações';
  }
  if (plan.status === 'concluido' && plan.extractedEventsCount === 0) {
    return 'Sem avaliações';
  }
  return PLAN_STATES[plan.status]?.label || 'Consultar estado';
}

function PlanQueue({ options, followed, initialOffer, onOffer, plans, selectedId, onSelect, onDeleted, onUploaded, history, page, changePage, onCatalog }) {
  const workspace = useSemesterPlans();
  const fileRef = useRef(null);
  const [dragging, setDragging] = useState(false);
  const [open, setOpen] = useState(true);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [inputMode, setInputMode] = useState(() => (workspace.rawText.text ? 'text' : 'pdf'));
  const [message, setMessage] = useState('');
  const selectedOffer = options.find(offer => offer.id === initialOffer);
  const append = files => {
    if (!files?.length || !selectedOffer) return;
    workspace.addFiles(files, selectedOffer);
    setOpen(true);
    setMessage(`${files.length} arquivo(s) na fila para ${offerLabel(selectedOffer)}.`);
  };
  const chooseFiles = () => fileRef.current?.click();
  const handleDeleteSubmissions = async () => {
    if (deleting) return;
    setDeleting(true);
    setDeleteError('');
    try {
      await workspace.deleteSubmissions();
      if (fileRef.current) fileRef.current.value = '';
      setDragging(false);
      setInputMode('pdf');
      setOpen(true);
      setConfirmDelete(false);
      setMessage('Envios excluídos. Você já pode enviar novos planos.');
      onDeleted();
    } catch (error) {
      setDeleteError(syllabusError(error));
    } finally {
      setDeleting(false);
    }
  };

  return <aside className="semester-section semester-queue" aria-labelledby="semester-queue-title">
    <div className="semester-section-heading">
      <h2 id="semester-queue-title">Seus planos</h2>
      <div className="semester-queue-heading-actions">
        <button
          type="button"
          className="semester-delete-submissions"
          aria-haspopup="dialog"
          onClick={() => { setDeleteError(''); setConfirmDelete(true); }}
        >
          <Icon>delete</Icon>Excluir envios
        </button>
        <button className="manage-icon-button semester-queue-toggle" type="button" aria-expanded={open} aria-controls="semester-queue-body"
          aria-label={open ? 'Recolher fila de planos' : 'Expandir fila de planos'} onClick={() => setOpen(!open)}><Icon>{open ? 'expand_less' : 'expand_more'}</Icon></button>
      </div>
    </div>
    {confirmDelete && <Modal title="Excluir envios de todas as turmas?" busy={deleting} onClose={() => setConfirmDelete(false)}>
      <p>Seus envios, textos e datas extraídas serão excluídos, incluindo as versões que você compartilhou a partir desses envios.</p>
      <p className="semester-delete-note">Datas já adicionadas às agendas e revisões feitas por outras pessoas serão preservadas.</p>
      <Feedback error={deleteError} />
      <div className="dialog-actions">
        <button type="button" className="manage-button" disabled={deleting} onClick={() => setConfirmDelete(false)}>Cancelar</button>
        <button type="button" className="manage-button settings-danger-button" disabled={deleting} onClick={handleDeleteSubmissions}>
          {deleting ? 'Excluindo…' : 'Excluir envios'}
        </button>
      </div>
    </Modal>}
    <div className="semester-plan-offer">
      <CustomSelect value={initialOffer || ''} onChange={onOffer} ariaLabel="Turma dos planos"
        disabled={!followed.length} placeholder={followed.length ? 'Selecione uma turma' : 'Nenhuma turma seguida'}
        options={followed.map(offer => ({
          value: offer.id,
          label: offer.subject_name,
          detail: followed.some(other => other.id !== offer.id && other.subject_name === offer.subject_name) ? offerLabel(offer) : undefined,
        }))} />
      {!followed.length ? <button className="management-text-button" type="button" onClick={onCatalog}>Selecionar turmas na Etapa 1</button>
        : !initialOffer && <small>Selecione uma turma antes de enviar um plano.</small>}
    </div>
    <input ref={fileRef} type="file" hidden accept=".pdf,application/pdf" multiple onChange={event => { append(event.target.files); event.target.value = ''; }} />
    <div className="semester-input-tabs" role="tablist" aria-label="Modo de envio do plano">
      <button type="button" role="tab" id="queue-tab-pdf" aria-selected={inputMode === 'pdf'} aria-controls="queue-panel-pdf"
        className={inputMode === 'pdf' ? 'is-active' : ''} onClick={() => setInputMode('pdf')}>
        <Icon>upload_file</Icon>Arquivo PDF
      </button>
      <button type="button" role="tab" id="queue-tab-text" aria-selected={inputMode === 'text'} aria-controls="queue-panel-text"
        className={inputMode === 'text' ? 'is-active' : ''} onClick={() => setInputMode('text')}>
        <Icon>notes</Icon>Colar texto
      </button>
    </div>
    <div id="queue-panel-pdf" role="tabpanel" aria-labelledby="queue-tab-pdf" hidden={inputMode !== 'pdf'}>
      <div className={`semester-drop${dragging ? ' is-dragging' : ''}`}
          onDragOver={event => { event.preventDefault(); if (selectedOffer) setDragging(true); }}
          onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget instanceof Node ? event.relatedTarget : null)) setDragging(false); }}
          onDrop={event => { event.preventDefault(); setDragging(false); append(event.dataTransfer.files); }}>
          <button id="semester-add-pdfs" className="manage-button primary" type="button" onClick={chooseFiles} disabled={!selectedOffer}><Icon>upload_file</Icon>Enviar PDF e extrair</button>
          <small>Arraste ou selecione PDFs com texto · até 10 MB e 10 páginas por arquivo</small>
      </div>
    </div>
    <div id="queue-panel-text" role="tabpanel" aria-labelledby="queue-tab-text" hidden={inputMode !== 'text'}>
      <TextEntry offer={selectedOffer} />
    </div>
    <output className="sr-only">{message}</output>
    <div id="semester-queue-body" className={open ? '' : 'semester-queue-collapsed'}>
      {!!workspace.uploads.length && <ul className="semester-queue-list">
        {workspace.uploads.map(item => <li key={item.id}>
          <div className="semester-queue-line">
            <Icon>description</Icon><div><strong>{item.name}</strong><small>{item.offer ? offerLabel(item.offer) : ''}</small></div>
            {item.status !== 'sending' && <button className="manage-icon-button" aria-label={`Retirar ${item.name} da fila`} onClick={() => workspace.remove(item.id)}><Icon>close</Icon></button>}
          </div>
          <small role={item.status === 'sending' ? 'status' : undefined}>{uploadLabels[item.status]}</small>
          <Feedback error={item.error} />
          {item.status === 'failed' && <button className="manage-button" onClick={() => workspace.retryUpload(item.id)}>Tentar novamente</button>}
          {item.text && item.status === 'failed' && !workspace.rawText.text && <button className="management-text-button" onClick={() => {
            workspace.setRawText({ text: item.text });
            setInputMode('text');
            onOffer(item.offer.id);
            workspace.remove(item.id);
          }}>Editar texto</button>}
          {item.status === 'uncertain' && <>
            <button className="manage-button" onClick={() => {
              if (initialOffer === item.offer.id) onUploaded();
              else onOffer(item.offer.id);
              workspace.acknowledgeUpload(item.id);
            }}>Consultar planos</button>
            {workspace.uploadNotice[item.id] && initialOffer === item.offer.id && page === 0 && !history.loading && !history.error && history.data &&
              <button className="management-text-button" onClick={() => workspace.retryUncertainUpload(item.id)}>Não encontrei o plano. Reenviar</button>}
          </>}
        </li>)}
      </ul>}
      <ul className="semester-queue-list">
        {plans.map(plan => {
          const pendingText = plan.authorizationRequired && plan.preparedTextAvailable;
          const state = resolveQueuePlanState(plan, workspace.authorizations);
          return <li key={plan.id} className={selectedId === plan.id ? 'is-current' : ''}>
            <div className="semester-queue-line"><Icon>{pendingText ? 'article' : PLAN_STATES[plan.status]?.icon || 'description'}</Icon>
              <div><strong>{plan.disciplina || plan.fileName}</strong>{plan.disciplina && <small>{plan.fileName}</small>}</div>
            </div>
            <button className={`manage-button${pendingText ? ' semester-text-action' : ''}`} aria-current={selectedId === plan.id ? 'true' : undefined}
              aria-label={`${state}: ${plan.fileName}`} onClick={() => onSelect(plan.id)}>{state}<Icon>arrow_forward</Icon></button>
            <Feedback error={workspace.planErrors[plan.id]} onRetry={() => workspace.loadPlan(plan.id, true)} />
          </li>;
        })}
      </ul>
      {history.loading && <output>Carregando planos…</output>}
      <Feedback error={history.error && syllabusError(history.error, 'historico')} onRetry={history.retry} />
      {history.data && (history.data.total > SYLLABUS_PAGE_SIZE || page > 0) && <nav aria-label="Páginas de planos" className="semester-pagination">
        <button className="manage-button" disabled={page === 0 || history.loading} onClick={() => changePage(page - 1)}>Anterior</button>
        <span>Página {page + 1}</span>
        <button className="manage-button" disabled={history.loading || (page + 1) * SYLLABUS_PAGE_SIZE >= history.data.total} onClick={() => changePage(page + 1)}>Próxima</button>
      </nav>}
    </div>
  </aside>;
}

function resolvePlanStatusMessage(plan) {
  if (plan.status === 'concluido' && plan.extractedEventsCount === 0) {
    return 'A análise terminou sem encontrar avaliações.';
  }
  if (plan.authorizationRequired) return 'O texto aguarda sua autorização.';
  return PLAN_STATES[plan.status]?.title || 'Estado indisponível';
}

function resolveVersionVisibilityNote(isShared, version) {
  if (isShared) return 'As avaliações desta versão estão disponíveis para seguidores autenticados da turma.';
  return version.withdrawnAt ? 'O compartilhamento foi retirado.' : 'Somente você pode ver esta versão.';
}

function VersionSharingControls({ version, isShared, confirmAction, busy, onConfirmAction, onCancelAction, onToggleSharing }) {
  const actionKey = `${version.id}:${isShared ? 'withdraw' : 'share'}`;
  if (confirmAction === actionKey) {
    return (
      <span className="shared-inline-confirm">
        <button
          type="button"
          className={`manage-button${isShared ? '' : ' primary'}`}
          disabled={busy}
          onClick={() => onToggleSharing(version, !isShared)}
        >
          {isShared ? 'Confirmar retirada' : 'Confirmar publicação'}
        </button>
        <button type="button" className="management-text-button" disabled={busy} onClick={onCancelAction}>
          Cancelar
        </button>
      </span>
    );
  }
  return (
    <button
      type="button"
      className={`manage-button${isShared ? ' shared-danger-action' : ' primary'}`}
      disabled={busy}
      onClick={() => onConfirmAction(actionKey)}
    >
      <Icon>{isShared ? 'visibility_off' : 'share'}</Icon>
      {isShared ? 'Retirar compartilhamento' : 'Publicar versão'}
    </button>
  );
}

function PlanVersionHistoryItem({ version, isAuthor, isAdmin, confirmAction, busy, onConfirmAction, onCancelAction, onToggleSharing }) {
  const isShared = version.visibility === 'compartilhada';
  const canWithdraw = isShared && (isAuthor || isAdmin);
  const canPublish = !isShared && isAuthor && version.number > 1 && version.candidates?.length > 0;

  return (
    <li>
      <div className="shared-history-info">
        <strong>Versão {version.number} · {isShared ? 'Compartilhada com a turma' : 'Privada'}</strong>
        <small>{resolveVersionVisibilityNote(isShared, version)}</small>
      </div>
      {(canWithdraw || canPublish) && (
        <VersionSharingControls
          version={version}
          isShared={isShared}
          confirmAction={confirmAction}
          busy={busy}
          onConfirmAction={onConfirmAction}
          onCancelAction={onCancelAction}
          onToggleSharing={onToggleSharing}
        />
      )}
    </li>
  );
}

function PlanDetails({ plan, refreshKey, onClose, onOpenExtraction, onSharedChanged }) {
  const workspace = useSemesterPlans();
  const { user, isAdmin } = useAuth();
  const [confirmAction, setConfirmAction] = useState(null);
  const [busy, setBusy] = useState(false);
  const [shareError, setShareError] = useState('');
  const [shareSuccess, setShareSuccess] = useState('');
  const canQueryVersions = plan.status === 'concluido' && Boolean(plan.offeringId);
  const loadVersions = useCallback(
    signal => (canQueryVersions ? syllabusApi.listVersions(plan.id, signal) : Promise.resolve({ items: [], total: 0 })),
    [canQueryVersions, plan.id],
  );
  const versions = useSyllabusResource(canQueryVersions ? `plan-versions:${plan.id}:${refreshKey}` : null, loadVersions);
  const versionItems = versions.data?.items || [];

  const handleToggleSharing = async (version, share) => {
    if (busy) return;
    setBusy(true);
    setShareError('');
    setShareSuccess('');
    try {
      if (share) {
        await syllabusApi.shareVersion(plan.id, version.id);
        setShareSuccess(`Versão ${version.number} compartilhada com os seguidores da turma.`);
      } else {
        await syllabusApi.withdrawVersion(plan.id, version.id);
        setShareSuccess(`Compartilhamento da versão ${version.number} retirado.`);
      }
      setConfirmAction(null);
      onSharedChanged();
    } catch (error) {
      setShareError(syllabusError(error));
    } finally {
      setBusy(false);
    }
  };

  return <section className="semester-section" aria-labelledby="semester-plan-title">
    <header className="semester-section-heading"><h2 id="semester-plan-title" tabIndex={-1}>{plan.disciplina || plan.fileName}</h2>
      <button className="manage-button" onClick={onClose}>Voltar às avaliações</button>
    </header>
    <output>{resolvePlanStatusMessage(plan)}</output>
    {plan.redactedCount > 0 && <output>Dados pessoais detectados foram removidos antes da análise.</output>}
    <Feedback error={plan.errorMessage || workspace.planErrors[plan.id]} onRetry={workspace.planErrors[plan.id] ? () => workspace.loadPlan(plan.id, true) : undefined} />
    {plan.preparedTextAvailable && !isProcessing(plan) && <button className="manage-button" onClick={onOpenExtraction}>Solicitar nova análise</button>}
    {isProcessing(plan) && <p>Você já pode adicionar outros planos ou revisar as avaliações disponíveis.</p>}
    {plan.status === 'falha' && <p>Adicione outro PDF com texto ou cole o cronograma para tentar novamente.</p>}
    {canQueryVersions && (
      <div className="shared-plan-details-sharing">
        <h3>Compartilhamento com a turma</h3>
        <Feedback error={shareError || (versions.error && versions.error.status !== 404 ? versions.error.message : '')} success={shareSuccess} />
        {versions.loading && <output>Consultando versões do plano…</output>}
        {versionItems.length > 0 && (
          <ul className="shared-version-history-list">
            {versionItems.map(version => (
              <PlanVersionHistoryItem
                key={version.id}
                version={version}
                isAuthor={version.authorId === user.id}
                isAdmin={isAdmin}
                confirmAction={confirmAction}
                busy={busy}
                onConfirmAction={key => { setConfirmAction(key); setShareError(''); setShareSuccess(''); }}
                onCancelAction={() => setConfirmAction(null)}
                onToggleSharing={handleToggleSharing}
              />
            ))}
          </ul>
        )}
      </div>
    )}
  </section>;
}

function resolveExplicitStep(rawStep, selectedId, initialOffer) {
  if (rawStep === '1') return 1;
  if (['2', '3', '4'].includes(rawStep) || Boolean(selectedId) || Boolean(initialOffer)) return 2;
  return null;
}

function formatStep2Summary({ pendingAuthCount, attentionCount, rowsLength, processingCount }) {
  if (pendingAuthCount > 0) {
    return `${pendingAuthCount} ${pendingAuthCount === 1 ? 'extração pendente' : 'extrações pendentes'}`;
  }
  if (attentionCount > 0) {
    return `${attentionCount} ${attentionCount === 1 ? 'data a revisar' : 'datas a revisar'}`;
  }
  if (rowsLength > 0) {
    return `${rowsLength} ${rowsLength === 1 ? 'avaliação' : 'avaliações'}`;
  }
  return processingCount > 0 ? `${processingCount} em análise` : 'Enviar planos e importar datas';
}

function resolveDatesTab(showSharedTab, requestedView, autoOpenShared, libraryOfferId, initialLibraryResult) {
  if (showSharedTab && requestedView === 'compartilhados') return 'shared';
  if (autoOpenShared && requestedView !== 'avaliacoes') {
    if (initialLibraryResult?.offeringId !== libraryOfferId) return null;
    if (initialLibraryResult.hasVersions) return 'shared';
  }
  return 'reviews';
}

function collectLoadedOffers(results) {
  return Object.fromEntries(
    results.flatMap(result => (
      result.status === 'fulfilled' && result.value[1]?.id === result.value[0] && result.value[1].available
        ? [result.value]
        : []
    )),
  );
}

function SemesterStepper({ activeStep, followedCount, step2Summary, onStep }) {
  return (
    <div className="semester-header-bar">
      <nav className="semester-stepper" aria-label="Etapas dos planos de ensino">
        <button
          type="button"
          className={`semester-step-btn${activeStep === 1 ? ' is-active' : ''}`}
          aria-current={activeStep === 1 ? 'step' : undefined}
          onClick={() => onStep(1)}
        >
          <span className="semester-step-number" aria-hidden="true">1</span>
          <span className="semester-step-copy">
            <strong>Selecionar turmas</strong>
            <small>{followedCount} {followedCount === 1 ? 'turma seguida' : 'turmas seguidas'}</small>
          </span>
        </button>
        <button
          type="button"
          className={`semester-step-btn${activeStep === 2 ? ' is-active' : ''}`}
          aria-current={activeStep === 2 ? 'step' : undefined}
          onClick={() => onStep(2)}
        >
          <span className="semester-step-number" aria-hidden="true">2</span>
          <span className="semester-step-copy">
            <strong>Organizar datas</strong>
            <small>{step2Summary}</small>
          </span>
        </button>
      </nav>
    </div>
  );
}

function SelectedPlanPanelContent({
  wrongOffer, extractionPlan, authorizations, selectedPlan, selectedId,
  libraryRefresh, closePlan, onOpenExtraction, refreshLibrary, planErrors, loadPlan,
}) {
  if (wrongOffer) {
    return <Feedback error="Este plano pertence a outra oferta. Abra-o na lista de planos da turma." />;
  }
  if (extractionPlan && authorizations[extractionPlan.id]?.automatic) {
    return <section className="semester-section"><h2 tabIndex={-1}>Iniciando extração</h2><output>Enviando o texto sanitizado para análise…</output></section>;
  }
  if (extractionPlan) {
    return <SemesterExtraction key={extractionPlan.id} plan={extractionPlan} onClose={closePlan} />;
  }
  if (selectedPlan) {
    return <PlanDetails key={selectedPlan.id} plan={selectedPlan} refreshKey={libraryRefresh}
      onClose={closePlan} onOpenExtraction={onOpenExtraction} onSharedChanged={refreshLibrary} />;
  }
  if (!selectedId) return null;
  return (
    <div className="semester-section">
      {planErrors[selectedId]
        ? <Feedback error={planErrors[selectedId]} onRetry={() => loadPlan(selectedId, true)} />
        : <output>Consultando plano…</output>}
    </div>
  );
}

function WorkspaceTabs({ datesTab, rowsCount, onSelectTab }) {
  return (
    <div className="semester-workspace-tabs" role="tablist" aria-label="Origem das datas">
      <button
        type="button"
        role="tab"
        id="workspace-tab-reviews"
        aria-selected={datesTab === 'reviews'}
        aria-controls="workspace-panel-reviews"
        className={datesTab === 'reviews' ? 'is-active' : ''}
        onClick={() => onSelectTab('reviews')}
      >
        <Icon>edit_calendar</Icon>
        <span>Minhas avaliações{rowsCount > 0 ? ` (${rowsCount})` : ''}</span>
      </button>
      <button
        type="button"
        role="tab"
        id="workspace-tab-shared"
        aria-selected={datesTab === 'shared'}
        aria-controls="workspace-panel-shared"
        className={datesTab === 'shared' ? 'is-active' : ''}
        onClick={() => onSelectTab('shared')}
      >
        <Icon>groups</Icon>
        <span>Planos compartilhados da turma</span>
      </button>
    </div>
  );
}

function buildMissingTimeOfferIds(allowedPlans, offers) {
  return [...new Set(
    allowedPlans
      .filter(plan => (
        plan.offeringId && !offers[plan.offeringId]
        && plan.candidates.some(candidate => candidate.type === 'prova' && !candidate.suggestedTime && !candidate.startsAt)
      ))
      .map(plan => plan.offeringId),
  )].sort((a, b) => a.localeCompare(b)).join(',');
}

function resolveFollowedOffers(followedItems, followChanges) {
  const changed = Object.entries(followChanges);
  return [
    ...followedItems.filter(offer => !Object.hasOwn(followChanges, offer.id)),
    ...changed.flatMap(([, offer]) => (offer ? [offer] : [])),
  ];
}

function isValidOpenOffer(offer, offerId) {
  return Boolean(offer && offer.id === offerId && typeof offer.available === 'boolean');
}

function buildOfferLookup(offerCache, followedOffers, openOfferData, openOfferId) {
  const offers = {
    ...offerCache,
    ...Object.fromEntries(followedOffers.map(offer => [offer.id, offer])),
  };
  if (isValidOpenOffer(openOfferData, openOfferId)) {
    offers[openOfferId] = openOfferData;
  }
  return offers;
}

function filterAllowedPlans(plans, authorizations) {
  return plans.filter(plan => (
    !authorizations[plan.id]?.busy
    && !authorizations[plan.id]?.uncertain
    && !plan.authorizationRequired
    && plan.status === 'concluido'
    && Boolean(plan.candidates?.length)
  ));
}

function collectOfferFilteredPlans({ historyItems, recent, cachedPlans, initialOffer }) {
  return [...new Map(
    [...historyItems, ...recent, ...Object.values(cachedPlans)]
      .filter(plan => !initialOffer || plan.offeringId === initialOffer)
      .map(plan => [plan.id, plan]),
  ).values()];
}

function resolveLibraryState(followedOffers, period, openOfferId) {
  const libraryPool = followedOffers.filter(offer => !period || periodOf(offer) === period);
  const libraryOfferId = openOfferId && followedOffers.some(offer => offer.id === openOfferId)
    ? openOfferId
    : (libraryPool[0]?.id || null);
  return { libraryPool, libraryOfferId };
}

function focusStepTarget(stepNumber, contentEl) {
  const stepRoot = document.getElementById(stepNumber === 1 ? 'semester-step-classes' : 'semester-step-dates');
  const active = document.activeElement;
  if ((active && stepRoot?.contains(active)) || stepRoot?.querySelector('.custom-select[data-open="true"]')) {
    return;
  }
  const target = stepNumber === 1
    ? document.getElementById('semester-catalog-title')
    : contentEl?.querySelector('[role="tab"][aria-selected="true"]')
      || document.getElementById('workspace-tab-shared')
      || document.getElementById('semester-review-title');
  target?.focus({ preventScroll: true });
}

function applyStepNavigationParams(next, stepNumber, offerId) {
  next.set('etapa', String(stepNumber));
  if (offerId) {
    next.set('oferta', offerId);
    next.delete('periodo');
    next.delete('plano');
    next.delete('pagina');
  }
  if (offerId || stepNumber === 1) next.delete('visao');
}

function SemesterPanel({ userId }) {
  const workspace = useSemesterPlans();
  const [params, setParams] = useSearchParams();
  const [autoStep, setAutoStep] = useState(null);
  const [extractionId, setExtractionId] = useState(null);
  const [followChanges, setFollowChanges] = useState({});
  const [offerCache, setOfferCache] = useState({});
  const [waitingFor, setWaitingFor] = useState(null);
  const [libraryRefresh, setLibraryRefresh] = useState(0);
  const [initialLibraryResult, setInitialLibraryResult] = useState(null);
  const legacyFocus = useRef(false);
  const contentRef = useRef(null);
  const seenPreparations = useRef(new Set(workspace.recent.map(plan => plan.id)));
  const selectedId = params.get('plano');
  const initialOffer = params.get('oferta');
  const rawStep = params.get('etapa');
  const explicitStep = resolveExplicitStep(rawStep, selectedId, initialOffer);
  const requestedPage = Number(params.get('pagina') || 1);
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 && requestedPage <= 100000 ? requestedPage - 1 : 0;
  const followed = useSyllabusResource(userId, loadFollowed);
  useEffect(() => {
    if (!followed.data) return;
    const ids = new Set(followed.data.items.map(offer => offer.id));
    setFollowChanges(current => {
      const pending = Object.entries(current).filter(([id, offer]) => ids.has(id) !== Boolean(offer));
      return pending.length === Object.keys(current).length ? current : Object.fromEntries(pending);
    });
  }, [followed.data]);
  const followedOffers = resolveFollowedOffers(followed.data?.items || empty, followChanges);
  const loadHistory = useCallback(signal => syllabusApi.list(page, signal, initialOffer), [page, initialOffer]);
  const [historyReset, setHistoryReset] = useState(0);
  const history = useSyllabusResource(`${userId}:${initialOffer}:${page}:${historyReset}`, loadHistory);
  const historyItems = history.data?.items || empty;
  const { observe, loadPlan } = workspace;
  const selectedPlan = workspace.plans[selectedId];
  const openOfferId = initialOffer || selectedPlan?.offeringId;
  const loadOffer = useCallback(signal => catalogApi.get(openOfferId, signal), [openOfferId]);
  const openOffer = useSyllabusResource(openOfferId, loadOffer);
  useEffect(() => {
    if (isValidOpenOffer(openOffer.data, openOfferId)) {
      setOfferCache(current => ({ ...current, [openOfferId]: openOffer.data }));
    }
  }, [openOffer.data, openOfferId]);

  const offers = buildOfferLookup(offerCache, followedOffers, openOffer.data, openOfferId);
  const allPlans = collectOfferFilteredPlans({
    historyItems,
    recent: workspace.recent,
    cachedPlans: workspace.plans,
    initialOffer,
  });
  const periods = [...new Set([...followedOffers, ...allPlans, ...Object.values(offerCache)].map(periodOf).filter(Boolean))]
    .sort((a, b) => b.localeCompare(a));
  const period = params.get('periodo') ?? (periodOf(offers[initialOffer] || selectedPlan) || '');
  const planPeriod = plan => periodOf(offers[plan.offeringId] || plan);
  const scoped = allPlans
    .filter(plan => !period || !planPeriod(plan) || period === planPeriod(plan) || plan.id === selectedId)
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  const allowedPlans = filterAllowedPlans(scoped, workspace.authorizations);
  const rows = allowedPlans.flatMap(plan => mergeReview(plan, offers[plan.offeringId]?.schedule, workspace.drafts));
  const available = followedOffers.map(offer => offers[offer.id]).filter(offer => offer?.available === true);
  const pageIds = new Set([...historyItems, ...workspace.recent].map(plan => plan.id));
  const queuePlans = scoped.filter(plan => pageIds.has(plan.id) || isProcessing(plan) || plan.id === selectedId || plan.authorizationRequired);
  const offerIds = buildMissingTimeOfferIds(allowedPlans, offers);
  useEffect(() => {
    if (!offerIds) return;
    const controller = new AbortController();
    void Promise.allSettled(offerIds.split(',').map(async id => [id, await catalogApi.get(id, controller.signal)]))
      .then(results => {
        if (controller.signal.aborted) return;
        const loaded = collectLoadedOffers(results);
        if (Object.keys(loaded).length) setOfferCache(current => ({ ...current, ...loaded }));
      });
    return () => controller.abort();
  }, [offerIds]);
  const extractionPlan = selectedPlan?.preparedTextAvailable && (selectedPlan.authorizationRequired || extractionId === selectedId) ? selectedPlan : null;
  const wrongOffer = selectedPlan && initialOffer && selectedPlan.offeringId !== initialOffer;
  const pendingAuth = scoped.find(plan => plan.authorizationRequired && plan.preparedTextAvailable && plan.id !== selectedId);

  useEffect(() => {
    if (explicitStep !== null || autoStep !== null) return;
    if (followed.loading || history.loading) return;
    const hasFollowed = (followed.data?.items?.length || 0) > 0;
    const hasPlans = (history.data?.items?.length || 0) > 0 || workspace.recent.length > 0 || Object.keys(workspace.plans).length > 0;
    setAutoStep(hasFollowed || hasPlans ? 2 : 1);
  }, [explicitStep, autoStep, followed.loading, followed.data, history.loading, history.data, workspace.recent.length, workspace.plans]);
  const activeStep = explicitStep ?? autoStep;

  useEffect(() => { observe(historyItems); }, [historyItems, observe]);
  useEffect(() => {
    const prepared = workspace.recent.filter(plan => !seenPreparations.current.has(plan.id));
    prepared.forEach(plan => seenPreparations.current.add(plan.id));
    if (activeStep !== 2 || !initialOffer || selectedId) return;
    const next = prepared.find(plan => plan.offeringId === initialOffer && plan.authorizationRequired && plan.preparedTextAvailable);
    if (!next) return;
    setWaitingFor(next.id);
    setParams(previous => {
      const search = new URLSearchParams(previous);
      search.set('plano', next.id);
      search.set('etapa', '2');
      search.set('visao', 'avaliacoes');
      return search;
    });
  }, [activeStep, initialOffer, selectedId, setParams, workspace.recent]);
  useEffect(() => { if (selectedId) loadPlan(selectedId); }, [selectedId, loadPlan]);
  useEffect(() => {
    if (legacyFocus.current || selectedId || !['3', '4'].includes(params.get('etapa'))) return;
    legacyFocus.current = true;
    document.getElementById('semester-review-title')?.focus();
  }, [selectedId, params]);
  useEffect(() => {
    if (!waitingFor || selectedId !== waitingFor || !selectedPlan) return;
    contentRef.current?.querySelector('h2')?.focus();
    setWaitingFor(null);
  }, [waitingFor, selectedId, selectedPlan]);

  const updateParams = update => setParams(previous => {
    const next = new URLSearchParams(previous);
    update(next);
    return next;
  });
  const changePeriod = value => updateParams(next => {
    next.set('periodo', value);
    for (const key of ['oferta', 'plano', 'pagina', 'visao']) next.delete(key);
    if (activeStep) next.set('etapa', String(activeStep));
  });
  const goToStep = (stepNumber, offerId) => {
    setAutoStep(stepNumber);
    updateParams(next => applyStepNavigationParams(next, stepNumber, offerId));
    requestAnimationFrame(() => focusStepTarget(stepNumber, contentRef.current));
  };
  const closePlan = () => {
    setAutoStep(2);
    updateParams(next => { next.delete('plano'); next.set('visao', 'avaliacoes'); next.set('etapa', '2'); });
    setExtractionId(null);
    requestAnimationFrame(() => document.getElementById('semester-review-title')?.focus());
  };
  const selectPlan = id => {
    setExtractionId(null);
    setWaitingFor(id);
    setAutoStep(2);
    updateParams(next => { next.set('plano', id); next.set('etapa', '2'); next.set('visao', 'avaliacoes'); });
  };
  const selectOffer = (id, view) => {
    setExtractionId(null);
    setAutoStep(2);
    updateParams(next => {
      if (id) {
        next.set('oferta', id);
        next.delete('periodo');
      } else next.delete('oferta');
      next.set('etapa', '2');
      if (view === 'reviews') next.set('visao', 'avaliacoes');
      else next.delete('visao');
      for (const key of ['plano', 'pagina']) next.delete(key);
    });
  };
  const onFollowed = (offer, value) => {
    const offerPeriod = periodOf(offer);
    if (value && offerPeriod && !initialOffer && !period) {
      changePeriod(offerPeriod);
    }
    setFollowChanges(current => ({ ...current, [offer.id]: value ? offer : null }));
    setOfferCache(current => ({ ...current, [offer.id]: offer }));
    followed.retry();
  };

  const { libraryPool, libraryOfferId } = resolveLibraryState(followedOffers, period, openOfferId);
  // The detail request auto-shares eligible v1 plans before returning the extraction result.
  const completedPlanIds = Object.values(workspace.plans)
    .filter(plan => plan.offeringId === libraryOfferId && plan.status === 'concluido' && plan.candidates?.length > 0)
    .map(plan => plan.id).sort((a, b) => a.localeCompare(b)).join(',');
  const refreshLibrary = () => setLibraryRefresh(count => count + 1);
  const onSubmissionsDeleted = () => {
    setExtractionId(null);
    setWaitingFor(null);
    updateParams(next => {
      for (const key of ['plano', 'pagina', 'visao']) next.delete(key);
      next.set('etapa', '2');
    });
    setHistoryReset(reset => reset + 1);
    refreshLibrary();
  };
  const uploadForOffer = offerId => {
    selectOffer(offerId, 'reviews');
    requestAnimationFrame(() => {
      document.querySelector('#queue-panel-pdf:not([hidden]) button, #queue-panel-text:not([hidden]) textarea')?.focus();
    });
  };

  const processingCount = scoped.filter(isProcessing).length;
  const pendingAuthCount = scoped.filter(plan => plan.authorizationRequired && plan.preparedTextAvailable).length;
  const attentionCount = rows.filter(row => row.attention).length;
  const addedCount = rows.filter(row => row.status === 'confirmado' && !row.candidate.removed).length;
  const step2Summary = formatStep2Summary({ pendingAuthCount, attentionCount, rowsLength: rows.length, processingCount });
  const showSharedTab = Boolean(libraryOfferId && !wrongOffer);
  const requestedView = params.get('visao');
  const autoOpenShared = showSharedTab && !selectedId && !['3', '4'].includes(rawStep)
    && (!initialOffer || initialOffer === libraryOfferId);
  const datesTab = resolveDatesTab(showSharedTab, requestedView, autoOpenShared, libraryOfferId, initialLibraryResult);
  const setDatesTab = tab => updateParams(next => {
    next.set('etapa', '2');
    next.set('visao', tab === 'shared' ? 'compartilhados' : 'avaliacoes');
  });

  return <div className="semester-panel">
    <SemesterStepper activeStep={activeStep} followedCount={followedOffers.length} step2Summary={step2Summary} onStep={goToStep} />
    <Feedback error={followed.error && 'Não foi possível carregar suas turmas.'} onRetry={followed.retry} />
    {activeStep === null && (
      <div className="semester-section"><output>Carregando suas turmas…</output></div>
    )}
    <div id="semester-step-classes" hidden={activeStep !== 1}>
      <SemesterCatalog
        userId={userId}
        period={period}
        periods={periods}
        followed={followedOffers}
        onFollowed={onFollowed}
        onContinue={offerId => goToStep(2, offerId)}
        onPeriodChange={changePeriod}
      />
    </div>
    <div id="semester-step-dates" hidden={activeStep !== 2}>
      <div className="semester-summary">
        <ul className="semester-metrics" aria-label="Resumo do semestre" aria-live="polite">
          <li className="is-processing"><Icon>autorenew</Icon><strong>{processingCount}</strong> em análise</li>
          <li className="is-auth"><Icon>article</Icon><strong>{pendingAuthCount}</strong> a extrair</li>
          <li className="is-attention"><Icon>edit_calendar</Icon><strong>{attentionCount}</strong> a revisar</li>
          <li className="is-added"><Icon>event_available</Icon><strong>{addedCount}</strong> adicionadas</li>
        </ul>
        <CustomSelect className="custom-input semester-summary-period" ariaLabel="Semestre"
          placeholder="Todos os semestres" value={period}
          options={(period && !periods.includes(period) ? [period, ...periods] : periods).map(value => ({ value, label: value }))}
          onChange={changePeriod} />
      </div>
      {initialOffer && <div className="semester-offer-context">
        <strong>{offers[initialOffer] ? offerLabel(offers[initialOffer]) : 'Planos da turma'}</strong>
        <button className="management-text-button" onClick={() => selectOffer('')}>Ver todos os planos</button>
        {offers[initialOffer]?.available === false && <span>Oferta indisponível para novos envios.</span>}
        <Feedback error={openOffer.error?.message} onRetry={openOffer.retry} />
      </div>}
      <div className="semester-layout">
        <PlanQueue options={available} followed={followedOffers} initialOffer={initialOffer} onOffer={selectOffer} plans={queuePlans} selectedId={!wrongOffer && selectedId} onSelect={selectPlan} onDeleted={onSubmissionsDeleted}
          history={history} page={page} onCatalog={() => goToStep(1)}
          onUploaded={() => { updateParams(next => next.delete('pagina')); history.retry(); }}
          changePage={index => updateParams(next => next.set('pagina', String(index + 1)))} />
        <div className="semester-content" ref={contentRef}>
          <SelectedPlanPanelContent
            wrongOffer={wrongOffer}
            extractionPlan={extractionPlan}
            authorizations={workspace.authorizations}
            selectedPlan={selectedPlan}
            selectedId={selectedId}
            libraryRefresh={libraryRefresh}
            closePlan={closePlan}
            onOpenExtraction={() => setExtractionId(selectedId)}
            refreshLibrary={refreshLibrary}
            planErrors={workspace.planErrors}
            loadPlan={loadPlan}
          />
          {selectedPlan && !selectedPlan.authorizationRequired && pendingAuth && <button className="manage-button" onClick={() => selectPlan(pendingAuth.id)}>Abrir próximo plano <Icon>arrow_forward</Icon></button>}
          {showSharedTab && <WorkspaceTabs datesTab={datesTab} rowsCount={rows.length} onSelectTab={setDatesTab} />}
          {datesTab === null && (
            <div className="semester-section"><output>Consultando planos compartilhados…</output></div>
          )}
          <div
            id="workspace-panel-reviews"
            role={showSharedTab ? 'tabpanel' : undefined}
            aria-labelledby={showSharedTab ? 'workspace-tab-reviews' : undefined}
            hidden={datesTab !== 'reviews'}
          >
            <SemesterReview
              plans={allowedPlans}
              allPlans={scoped}
              rows={rows}
              offers={offers}
              onPlan={selectPlan}
              onOpenCatalog={() => goToStep(1)}
              onOpenShared={showSharedTab ? () => setDatesTab('shared') : undefined}
            />
          </div>
          {showSharedTab && (
            <div
              id="workspace-panel-shared"
              role="tabpanel"
              aria-labelledby="workspace-tab-shared"
              hidden={datesTab !== 'shared'}
            >
              <SharedClassPlans
                key={libraryOfferId}
                offeringId={libraryOfferId}
                offer={offers[libraryOfferId]}
                offers={libraryPool}
                refreshKey={`${libraryRefresh}:${completedPlanIds}`}
                onInitialResult={setInitialLibraryResult}
                onSelectOffer={selectOffer}
                onUploadForOffer={offers[libraryOfferId]?.available === true ? uploadForOffer : undefined}
                onSharedChanged={refreshLibrary}
                onImported={() => { if (selectedId) loadPlan(selectedId, true); }}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  </div>;
}

function GuestTeachingPlanNotice() {
  return <div className="semester-panel">
    <section className="semester-section semester-guest" aria-labelledby="semester-guest-title">
      <Icon>lock</Icon>
      <h2 id="semester-guest-title">Entre na sua conta para acessar planos de ensino</h2>
      <p>
        Faça login para seguir turmas do catálogo, consultar versões compartilhadas, enviar planos de ensino
        e importar avaliações para sua agenda pessoal.
      </p>
      <div className="semester-guest-actions">
        <Link className="manage-button primary" to="/?auth=login">Entrar na conta<Icon>arrow_forward</Icon></Link>
        <Link className="manage-button" to="/?auth=signup">Criar conta</Link>
      </div>
    </section>
  </div>;
}

export default function TeachingPlanPage() {
  const { user } = useAuth();
  return <ManagementShell title="Planos de ensino" description="Organize as datas das suas disciplinas.">
    {user ? <SemesterPanel key={user.id} userId={user.id} /> : <GuestTeachingPlanNotice />}
  </ManagementShell>;
}
