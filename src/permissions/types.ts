export type PermissionCapability =
  | 'camera'
  | 'microphone'
  | 'geolocation'
  | 'notifications'
  | 'clipboard-read'
  | 'clipboard-sanitized-write'
  | 'midi'
  | 'midi-sysex'
  | 'pointerLock'
  | 'screen-share'
  | 'open-external';

export type PermissionDecision = 'allow-once' | 'allow-always' | 'deny';

export interface CapabilityRequirement {
  capability: PermissionCapability;
  requiresSecureContext: boolean;
  requiresUserGesture: boolean;
  platformSupport: readonly ('darwin' | 'win32' | 'linux')[];
  electronPermissionNames: readonly string[];
  description: string;
}

export const ALL_PLATFORMS = ['darwin', 'win32', 'linux'] as const;

export const SUPPORTED_CAPABILITY_MATRIX: Readonly<Record<PermissionCapability, CapabilityRequirement>> = {
  'camera': {
    capability: 'camera',
    requiresSecureContext: true,
    requiresUserGesture: false,
    platformSupport: ALL_PLATFORMS,
    electronPermissionNames: ['media', 'camera'],
    description: 'Acesso à câmera de vídeo',
  },
  'microphone': {
    capability: 'microphone',
    requiresSecureContext: true,
    requiresUserGesture: false,
    platformSupport: ALL_PLATFORMS,
    electronPermissionNames: ['media', 'microphone'],
    description: 'Acesso ao microfone de áudio',
  },
  'geolocation': {
    capability: 'geolocation',
    requiresSecureContext: true,
    requiresUserGesture: false,
    platformSupport: ALL_PLATFORMS,
    electronPermissionNames: ['geolocation'],
    description: 'Acesso à localização geográfica aproximada',
  },
  'notifications': {
    capability: 'notifications',
    requiresSecureContext: true,
    requiresUserGesture: false,
    platformSupport: ALL_PLATFORMS,
    electronPermissionNames: ['notifications'],
    description: 'Exibição de notificações do sistema',
  },
  'clipboard-read': {
    capability: 'clipboard-read',
    requiresSecureContext: true,
    requiresUserGesture: true,
    platformSupport: ALL_PLATFORMS,
    electronPermissionNames: ['clipboard-read'],
    description: 'Leitura da área de transferência',
  },
  'clipboard-sanitized-write': {
    capability: 'clipboard-sanitized-write',
    requiresSecureContext: false,
    requiresUserGesture: false,
    platformSupport: ALL_PLATFORMS,
    electronPermissionNames: ['clipboard-sanitized-write'],
    description: 'Escrita na área de transferência',
  },
  'midi': {
    capability: 'midi',
    requiresSecureContext: false,
    requiresUserGesture: false,
    platformSupport: ALL_PLATFORMS,
    electronPermissionNames: ['midi'],
    description: 'Acesso a dispositivos MIDI',
  },
  'midi-sysex': {
    capability: 'midi-sysex',
    requiresSecureContext: true,
    requiresUserGesture: false,
    platformSupport: ALL_PLATFORMS,
    electronPermissionNames: ['midiSysex', 'midi-sysex'],
    description: 'Acesso a comandos avançados MIDI Sysex',
  },
  'pointerLock': {
    capability: 'pointerLock',
    requiresSecureContext: false,
    requiresUserGesture: true,
    platformSupport: ALL_PLATFORMS,
    electronPermissionNames: ['pointerLock'],
    description: 'Bloqueio e captura do cursor do ponteiro',
  },
  'screen-share': {
    capability: 'screen-share',
    requiresSecureContext: true,
    requiresUserGesture: true,
    platformSupport: ALL_PLATFORMS,
    electronPermissionNames: ['display-capture', 'screen-share'],
    description: 'Compartilhamento de tela e janelas',
  },
  'open-external': {
    capability: 'open-external',
    requiresSecureContext: false,
    requiresUserGesture: true,
    platformSupport: ALL_PLATFORMS,
    electronPermissionNames: ['openExternal', 'open-external'],
    description: 'Abertura de aplicativos ou protocolos externos',
  },
};

export function isSupportedCapability(capability: string): capability is PermissionCapability {
  return Object.prototype.hasOwnProperty.call(SUPPORTED_CAPABILITY_MATRIX, capability);
}

/**
 * Maps an Electron permission request string and its details to our canonical PermissionCapability.
 * Returns null if the permission is unknown or not supported (Deny-By-Default).
 */
export function mapElectronPermissionToCapability(
  permission: string,
  details?: Record<string, unknown>
): PermissionCapability | null {
  if (permission === 'media') {
    const mediaType = details?.mediaType as string | undefined;
    const mediaTypes = details?.mediaTypes as string[] | undefined;
    const requestedTypes = new Set<string>([
      ...(mediaType ? [mediaType] : []),
      ...(Array.isArray(mediaTypes) ? mediaTypes : []),
    ]);
    // Electron's boolean callback grants or denies the whole request. A
    // combined audio+video request cannot be safely reduced to one stored
    // capability, so fail closed until the site requests each device alone.
    const requestsCamera = requestedTypes.has('video');
    const requestsMicrophone = requestedTypes.has('audio');
    if (requestsCamera && requestsMicrophone) return null;
    if (requestsCamera) {
      return 'camera';
    }
    if (requestsMicrophone) {
      return 'microphone';
    }
    return null;
  }

  if (permission === 'camera') return 'camera';
  if (permission === 'microphone') return 'microphone';
  if (permission === 'geolocation') return 'geolocation';
  if (permission === 'notifications') return 'notifications';
  if (permission === 'clipboard-read') return 'clipboard-read';
  if (permission === 'clipboard-sanitized-write') return 'clipboard-sanitized-write';
  if (permission === 'midi') return 'midi';
  if (permission === 'midiSysex' || permission === 'midi-sysex') return 'midi-sysex';
  if (permission === 'pointerLock') return 'pointerLock';
  if (permission === 'display-capture' || permission === 'screen-share') return 'screen-share';
  if (permission === 'openExternal' || permission === 'open-external') return 'open-external';


  return null;
}

export interface StoredPermissionRecord {
  origin: string;
  partition: string;
  capability: PermissionCapability;
  decision: 'allow-always' | 'deny';
  updatedAt: string;
}

export interface SitePermissionsStoreData {
  version: number;
  records: Record<string, StoredPermissionRecord>;
}

export interface RedactedPermissionDiagnostic {
  timestamp: string;
  capability: PermissionCapability | 'unknown';
  origin: string;
  partition: string;
  decision: PermissionDecision | 'deny-invalid-context' | 'deny-unsupported' | 'deny-missing-gesture' | 'expired';
  reason?: string;
}
