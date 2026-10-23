import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';

export type Locale = 'en' | 'pt-BR';

const enTranslations = {
  'app.tabs.chat': 'Chat',
  'app.tabs.settings': 'Settings',
  'app.closePanel': 'Close panel',
  'command.open': 'Open command bar',
  'command.pill': 'Search or command…',
  'command.placeholder': 'Enter a URL or ask Oyvyo…',
  'command.escape': 'Esc to close',
  'command.agentPanel': 'Toggle Oyvyo agent panel',
  'command.settings': 'Open AI and model settings',
  'command.newTab': 'Create a new tab',
  'command.unavailable': 'The command is unavailable.',
  'command.createFailed': 'Could not create the tab. Try again.',
  'command.invalidUrl': 'This address is invalid or blocked.',
  'command.noTab': 'Open a tab before sending a request to Oyvyo.',
  'chat.title': 'Chat',
  'chat.status.available': 'Available',
  'chat.status.busy': 'Working',
  'chat.status.line': 'WebSocket: {status} • Mode: {mode}',
  'chat.connection.connecting': 'connecting',
  'chat.connection.open': 'open',
  'chat.connection.closed': 'closed',
  'chat.connection.error': 'error',
  'chat.mode.user': 'User',
  'chat.mode.ai': 'AI',
  'chat.thinking.toggle.show': 'View planning',
  'chat.thinking.toggle.hide': 'Hide planning',
  'chat.input.placeholder': 'Describe the goal or action…',
  'chat.message.assistant': 'Assistant',
  'chat.message.user': 'You',
  'chat.message.thinking.show': 'Show thinking',
  'chat.message.thinking.hide': 'Hide thinking',
  'chat.message.plan.show': 'Show plan',
  'chat.message.plan.hide': 'Hide plan',
  'chat.plan.title': 'Action plan',
  'chat.goals.title': 'Goals Summary',
  'chat.goals.progress': '{completed} of {total}',
  'chat.goals.allCompleted': 'All goals achieved',
  'chat.goals.failed': 'Task not completed',
  'chat.plan.successCriteria': 'Success criteria',
  'chat.plan.result': 'Result',
  'chat.plan.status.pending': 'Pending',
  'chat.plan.status.in_progress': 'In progress',
  'chat.plan.status.completed': 'Completed',
  'chat.plan.status.failed': 'Failed',
  'chat.websocketUnavailable': 'Unable to send message: WebSocket is not connected.',
  'chat.abort.button': 'Stop',
  'chat.guide.placeholder': 'Guide the agent while it works…',
  'chat.guide.send': 'Send guidance',
  'chat.guide.resumed': 'I received your guidance and resumed the task.',
  'chat.send': 'Send',
  'chat.permission.title': 'Confirmation Required',
  'chat.permission.risk': 'Risk: {risk}',
  'chat.permission.reject': 'Reject',
  'chat.permission.approve': 'Approve',
  'bookmarks.removeConfirm': 'Remove this bookmark?',
  'bookmarks.removeTitle': 'Remove bookmark',
  'bookmarks.more': '+ {count} more',
  'bookmarks.less': '« Less',
  'settings.title': 'Settings',
  'settings.language.label': 'Language',
  'settings.language.en': 'English',
  'settings.language.pt': 'Portuguese (Brazil)',
  'settings.bookmarks.title': 'Bookmarks',
  'settings.bookmarks.showBar': 'Show bookmarks bar',
  'settings.import.title': 'Import Browser Data',
  'settings.import.addTests': 'Add Test Bookmarks',
  'settings.import.selectLabel': 'Select Browser Profile',
  'settings.import.placeholder': '-- Select a browser --',
  'settings.import.button': 'Import Bookmarks',
  'settings.import.importing': 'Importing...',
  'settings.import.success': 'Imported {count} new bookmarks successfully! ({skipped} duplicates skipped)',
  'settings.import.historySummary': 'History: {added} added, {merged} merged, {ignored} ignored, {failed} failed.',
  'settings.import.none': 'No new bookmarks to import. All {total} bookmarks already exist.',
  'settings.import.error': 'Error: {error}',
  'settings.import.noBrowser': 'No browsers detected. Make sure Chrome, Edge, Firefox, or other browsers are installed.',
  'settings.import.testsAdded': 'Added {count} test bookmarks!',
  'settings.provider.title': 'AI Provider',
  'settings.provider.ollama': 'Ollama (local/remote)',
  'settings.provider.anthropic': 'Claude (Anthropic)',
  'settings.provider.gemini': 'Gemini (Google)',
  'settings.provider.embedded': 'Embedded (Local GGUF)',
  'settings.vision.title': 'Vision Model',
  'settings.vision.description': 'Embedded high-accuracy visual scout for UI element detection and coordinate grounding.',
  'settings.vision.status.installed': 'Ready (Installed)',
  'settings.vision.status.missing': 'Not downloaded',
  'settings.vision.status.partial': 'Partially downloaded',
  'settings.vision.status.downloading': 'Downloading vision model...',
  'settings.vision.download': 'Download ShowUI-2B and vision projector (~2.45GB)',
  'settings.vision.downloading': 'Downloading... {percentage}%',
  'settings.provider.anthropicKey': 'Anthropic API Key',
  'settings.provider.geminiKey': 'Gemini API Key',
  'settings.ollama.url': 'Ollama API URL',
  'settings.ollama.key': 'Ollama API Key',
  'settings.models.title': 'Models',
  'settings.models.description': 'Select the AI models to power each agent role. Models are detected from your local Ollama installation.',
  'settings.models.role.controller': 'Controller Model',
  'settings.models.role.perception': 'Perception Model',
  'settings.models.role.action': 'Action Model',
  'settings.models.role.planning': 'Planning Model',
  'settings.models.placeholder': '-- Select a model --',
  'settings.models.manualPlaceholder': 'e.g. qwen2.5:7b',
  'settings.models.note': 'Note: Could not detect local models. Make sure Ollama is running safely. You can still type the model name manually above.',
  'settings.toggle.simulateHuman': 'Simulate human interaction (DOM)',
  'settings.toggle.embedded': 'Use embedded models (WebGPU)',
  'settings.toggle.aiControl': 'Enable AI Control (system input)',
  'settings.toggle.aiControlNote': 'Controls the mouse and keyboard at the OS level. Requires explicit consent. Native HID drivers are NOT bundled.',
  'settings.toggle.aiControlConsentRecorded': 'Consent recorded at {timestamp}',
  'settings.toggle.aiControlConsentRequired': 'AI control requires explicit consent before activation.',
  'settings.toggle.aiControlConfirm': 'AI Control (system input) requires explicit consent. Continue enabling?',
  'tabs.new': 'New Tab',
  'tabs.closeTitle': 'Close tab',
  'tabs.newTitle': 'New tab',
  'browser.back': 'Go back',
  'browser.forward': 'Go forward',
  'browser.refresh': 'Refresh',
  'browser.urlPlaceholder': 'Enter URL or search...',
  'browser.urlPlaceholderLocked': 'Agent is working...',
  'browser.go': 'Go',
  'browser.aiAssistant': 'AI Assistant (Ctrl+K)',
  'browser.devtools': 'Toggle DevTools (F12)',
  'browser.overlayMessage': "Browser content is rendered here by Electron's native BrowserView",
  'cdp.notConnected': 'Chrome CDP Not Connected',
  'browser.cdpConnected': 'CDP connected',
  'browser.cdpDisconnected': 'CDP disconnected',
  'browser.cdpUnknown': 'CDP status unknown',
  'cdp.launchHint': 'To use the browser, launch Chrome with remote debugging:',
  'cdp.refreshHint': 'Then refresh this window.',
  'recovery.title': 'Restore previous session?',
  'recovery.description': 'Oyvyo closed unexpectedly. Would you like to restore your {count} previous tabs?',
  'recovery.descriptionSingular': 'Oyvyo closed unexpectedly. Would you like to restore your previous tab?',
  'recovery.discard': 'Start fresh',
  'recovery.restore': 'Restore tabs',
  'history.title': 'History',
  'history.showAll': 'Show full history',
  'downloads.title': 'Downloads',
  'downloads.empty': 'No downloads yet',
  'downloads.searchPlaceholder': 'Search downloads...',
  'downloads.clearAll': 'Clear downloads',
  'downloads.pause': 'Pause',
  'downloads.resume': 'Resume',
  'downloads.cancel': 'Cancel',
  'downloads.retry': 'Retry',
  'downloads.open': 'Open file',
  'downloads.showInFolder': 'Show in folder',
  'downloads.removeFromHistory': 'Remove from history',
  'downloads.state.queued': 'Queued',
  'downloads.state.progressing': 'Downloading',
  'downloads.state.paused': 'Paused',
  'downloads.state.completed': 'Completed',
  'downloads.state.cancelled': 'Cancelled',
  'downloads.state.interrupted': 'Interrupted',
  'downloads.state.blocked': 'Blocked',
  'downloads.state.failed': 'Failed',
  'downloads.dangerWarning': 'This file may be harmful.',
  'downloads.acceptDanger': 'Keep anyway',
  'select.placeholder': 'Select…',
} as const;

type TranslationKey = keyof typeof enTranslations;

const ptBRTranslations: Record<TranslationKey, string> = {
  'app.tabs.chat': 'Chat',
  'app.tabs.settings': 'Configurações',
  'app.closePanel': 'Fechar painel',
  'command.open': 'Abrir painel de comando',
  'command.pill': 'Buscar ou comandar…',
  'command.placeholder': 'Digite uma URL ou peça algo ao Oyvyo…',
  'command.escape': 'Esc para fechar',
  'command.agentPanel': 'Alternar painel do Agente Oyvyo',
  'command.settings': 'Abrir configurações de IA e modelos',
  'command.newTab': 'Criar nova aba',
  'command.unavailable': 'Este comando está indisponível.',
  'command.createFailed': 'Não foi possível criar a aba. Tente novamente.',
  'command.invalidUrl': 'Este endereço é inválido ou bloqueado.',
  'command.noTab': 'Abra uma aba antes de enviar um pedido ao Oyvyo.',
  'chat.title': 'Chat',
  'chat.status.available': 'Disponível',
  'chat.status.busy': 'Trabalhando',
  'chat.status.line': 'WebSocket: {status} • Modo: {mode}',
  'chat.connection.connecting': 'conectando',
  'chat.connection.open': 'conectado',
  'chat.connection.closed': 'desconectado',
  'chat.connection.error': 'erro',
  'chat.mode.user': 'Usuário',
  'chat.mode.ai': 'IA',
  'chat.thinking.toggle.show': 'Ver planejamento',
  'chat.thinking.toggle.hide': 'Ocultar planejamento',
  'chat.input.placeholder': 'Descreva o objetivo ou ação…',
  'chat.message.assistant': 'Assistente',
  'chat.message.user': 'Você',
  'chat.message.thinking.show': 'Mostrar raciocínio',
  'chat.message.thinking.hide': 'Esconder raciocínio',
  'chat.message.plan.show': 'Mostrar plano',
  'chat.message.plan.hide': 'Esconder plano',
  'chat.plan.title': 'Plano de ação',
  'chat.goals.title': 'Resumo de Metas',
  'chat.goals.progress': '{completed} de {total}',
  'chat.goals.allCompleted': 'Todas as metas atingidas',
  'chat.goals.failed': 'Tarefa não concluída',
  'chat.plan.successCriteria': 'Critério de sucesso',
  'chat.plan.result': 'Resultado',
  'chat.plan.status.pending': 'Pendente',
  'chat.plan.status.in_progress': 'Em progresso',
  'chat.plan.status.completed': 'Concluído',
  'chat.plan.status.failed': 'Falhou',
  'chat.websocketUnavailable': 'Não foi possível enviar a mensagem: o WebSocket não está conectado.',
  'chat.abort.button': 'Parar',
  'chat.guide.placeholder': 'Oriente o agente enquanto ele trabalha…',
  'chat.guide.send': 'Enviar orientação',
  'chat.guide.resumed': 'Recebi sua orientação e retomei a tarefa.',
  'chat.send': 'Enviar',
  'chat.permission.title': 'Confirmação necessária',
  'chat.permission.risk': 'Risco: {risk}',
  'chat.permission.reject': 'Rejeitar',
  'chat.permission.approve': 'Aprovar',
  'bookmarks.removeConfirm': 'Remover este favorito?',
  'bookmarks.removeTitle': 'Remover favorito',
  'bookmarks.more': '+ {count} mais',
  'bookmarks.less': '« Menos',
  'settings.title': 'Configurações',
  'settings.language.label': 'Idioma',
  'settings.language.en': 'Inglês',
  'settings.language.pt': 'Português (Brasil)',
  'settings.bookmarks.title': 'Favoritos',
  'settings.bookmarks.showBar': 'Exibir barra de favoritos',
  'settings.import.title': 'Importar dados do navegador',
  'settings.import.addTests': 'Adicionar favoritos de teste',
  'settings.import.selectLabel': 'Selecionar perfil do navegador',
  'settings.import.placeholder': '-- Selecione um navegador --',
  'settings.import.button': 'Importar favoritos',
  'settings.import.importing': 'Importando...',
  'settings.import.success': 'Importados {count} novos favoritos! ({skipped} duplicados ignorados)',
  'settings.import.historySummary': 'Histórico: {added} adicionados, {merged} mesclados, {ignored} ignorados, {failed} falhas.',
  'settings.import.none': 'Nenhum favorito novo para importar. Todos os {total} já existem.',
  'settings.import.error': 'Erro: {error}',
  'settings.import.noBrowser': 'Nenhum navegador detectado. Certifique-se de que Chrome, Edge, Firefox ou outros estejam instalados.',
  'settings.import.testsAdded': '{count} favoritos de teste adicionados!',
  'settings.provider.title': 'Provedor de IA',
  'settings.provider.ollama': 'Ollama (local/remoto)',
  'settings.provider.anthropic': 'Claude (Anthropic)',
  'settings.provider.gemini': 'Gemini (Google)',
  'settings.provider.embedded': 'Embarcado (GGUF Local)',
  'settings.vision.title': 'Modelo de Visão',
  'settings.vision.description': 'Scout visual embarcado de alta precisão para detecção de elementos UI e coordenadas reais.',
  'settings.vision.status.installed': 'Pronto para uso (Instalado)',
  'settings.vision.status.missing': 'Não baixado',
  'settings.vision.status.partial': 'Parcialmente baixado',
  'settings.vision.status.downloading': 'Baixando modelo de visão...',
  'settings.vision.download': 'Baixar ShowUI-2B e projetor visual (~2,45GB)',
  'settings.vision.downloading': 'Baixando... {percentage}%',
  'settings.provider.anthropicKey': 'Chave da API Anthropic',
  'settings.provider.geminiKey': 'Chave da API Gemini',
  'settings.ollama.url': 'URL da API do Ollama',
  'settings.ollama.key': 'Chave da API do Ollama',
  'settings.models.title': 'Modelos',
  'settings.models.description': 'Selecione os modelos de IA para cada papel. Os modelos são detectados da sua instalação local do Ollama.',
  'settings.models.role.controller': 'Modelo do controlador',
  'settings.models.role.perception': 'Modelo de percepção',
  'settings.models.role.action': 'Modelo de ação',
  'settings.models.role.planning': 'Modelo de planejamento',
  'settings.models.placeholder': '-- Selecione um modelo --',
  'settings.models.manualPlaceholder': 'ex.: qwen2.5:7b',
  'settings.models.note': 'Aviso: não foi possível detectar modelos locais. Certifique-se de que o Ollama esteja em execução. Você ainda pode digitar o nome do modelo acima.',
  'settings.toggle.simulateHuman': 'Simular interação humana (DOM)',
  'settings.toggle.embedded': 'Usar modelos embarcados (WebGPU)',
  'settings.toggle.aiControl': 'Ativar controle por IA (input do sistema)',
  'settings.toggle.aiControlNote': 'Controla o mouse e o teclado no nível do SO. Exige consentimento explícito. Drivers HID nativos não estão inclusos.',
  'settings.toggle.aiControlConsentRecorded': 'Consentimento registrado em {timestamp}',
  'settings.toggle.aiControlConsentRequired': 'O controle por IA exige consentimento expresso antes da ativação.',
  'settings.toggle.aiControlConfirm': 'O controle por IA (input do sistema) requer consentimento explícito. Deseja continuar?',
  'tabs.new': 'Nova guia',
  'tabs.closeTitle': 'Fechar guia',
  'tabs.newTitle': 'Nova aba',
  'browser.back': 'Voltar',
  'browser.forward': 'Avançar',
  'browser.refresh': 'Recarregar',
  'browser.urlPlaceholder': 'Digite a URL ou pesquisa...',
  'browser.urlPlaceholderLocked': 'O agente está trabalhando...',
  'browser.go': 'Ir',
  'browser.aiAssistant': 'Assistente de IA (Ctrl+K)',
  'browser.devtools': 'Alternar DevTools (F12)',
  'browser.overlayMessage': 'O conteúdo do navegador é renderizado aqui pelo BrowserView nativo do Electron',
  'cdp.notConnected': 'Chrome CDP não conectado',
  'browser.cdpConnected': 'CDP conectado',
  'browser.cdpDisconnected': 'CDP desconectado',
  'browser.cdpUnknown': 'Status CDP desconhecido',
  'cdp.launchHint': 'Para usar o navegador, inicie o Chrome com depuração remota:',
  'cdp.refreshHint': 'Depois atualize esta janela.',
  'recovery.title': 'Restaurar sessão anterior?',
  'recovery.description': 'O Oyvyo foi fechado inesperadamente. Deseja restaurar suas {count} abas anteriores?',
  'recovery.descriptionSingular': 'O Oyvyo foi fechado inesperadamente. Deseja restaurar sua aba anterior?',
  'recovery.discard': 'Iniciar limpo',
  'recovery.restore': 'Restaurar abas',
  'history.title': 'Histórico',
  'history.showAll': 'Exibir todo o histórico',
  'downloads.title': 'Downloads',
  'downloads.empty': 'Nenhum download ainda',
  'downloads.searchPlaceholder': 'Pesquisar downloads...',
  'downloads.clearAll': 'Limpar downloads',
  'downloads.pause': 'Pausar',
  'downloads.resume': 'Retomar',
  'downloads.cancel': 'Cancelar',
  'downloads.retry': 'Tentar novamente',
  'downloads.open': 'Abrir arquivo',
  'downloads.showInFolder': 'Mostrar na pasta',
  'downloads.removeFromHistory': 'Remover do histórico',
  'downloads.state.queued': 'Na fila',
  'downloads.state.progressing': 'Baixando',
  'downloads.state.paused': 'Pausado',
  'downloads.state.completed': 'Concluído',
  'downloads.state.cancelled': 'Cancelado',
  'downloads.state.interrupted': 'Interrompido',
  'downloads.state.blocked': 'Bloqueado',
  'downloads.state.failed': 'Falha',
  'downloads.dangerWarning': 'Este arquivo pode ser perigoso.',
  'downloads.acceptDanger': 'Manter mesmo assim',
  'select.placeholder': 'Selecione…',
};

const translations: Record<Locale, Record<TranslationKey, string>> = {
  en: enTranslations,
  'pt-BR': ptBRTranslations,
};

interface I18nContextValue {
  locale: Locale;
  t: (key: TranslationKey, params?: Record<string, string | number>) => string;
  setLocale: (locale: Locale) => void;
}

const I18nContext = createContext<I18nContextValue>({
  locale: 'en',
  t: (key: TranslationKey) => key,
  setLocale: () => { },
});

const formatTemplate = (template: string, params?: Record<string, string | number>): string => {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, token) => (token in params ? String(params[token]) : match));
};

const translate = (locale: Locale, key: TranslationKey, params?: Record<string, string | number>): string => {
  const template =
    translations[locale]?.[key] ??
    translations.en[key] ??
    key;
  return formatTemplate(template, params);
};

export const translateForLocale = (
  locale: Locale,
  key: TranslationKey,
  params?: Record<string, string | number>,
): string => translate(locale, key, params);

export const I18nProvider: React.FC<{
  locale: Locale;
  onLocaleChange?: (locale: Locale) => void;
  children: React.ReactNode;
}> = ({ locale, onLocaleChange, children }) => {
  const [currentLocale, setCurrentLocale] = useState<Locale>(locale);

  useEffect(() => {
    setCurrentLocale(locale);
  }, [locale]);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = currentLocale;
    }
  }, [currentLocale]);

  const value = useMemo<I18nContextValue>(() => ({
    locale: currentLocale,
    t: (key, params) => translate(currentLocale, key, params),
    setLocale: (next) => {
      setCurrentLocale(next);
      if (onLocaleChange) {
        onLocaleChange(next);
      }
    },
  }), [currentLocale, onLocaleChange]);

  return (
    <I18nContext.Provider value={value}>
      {children}
    </I18nContext.Provider>
  );
};

export const useTranslation = (): I18nContextValue => useContext(I18nContext);

export const getDefaultLocale = (): Locale => {
  if (typeof navigator !== 'undefined' && navigator.language?.toLowerCase().startsWith('pt')) {
    return 'pt-BR';
  }
  return 'en';
};
