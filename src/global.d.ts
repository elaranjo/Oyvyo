import type { ChatInput } from './security/ipc_contracts';
import { Tab } from './ui/TabBar';
import type { ProfileContext, ProfileMetadata } from './profiles/schemas';
import type { BrowserDefaultSettings } from './profiles/settings_schemas';
import type { DefaultBrowserCheckResult, DefaultBrowserRequestResult } from './profiles/default_browser_adapter';
import type { ProfileDeletionResult } from './profiles/profile_deletion_coordinator';
import type {
    DownloadItemRecord,
    DownloadCommand,
    DownloadQueryOptions,
    DownloadQueryResult,
} from './downloads/types';

export interface NavigationEntry {
    index: number;
    url: string;
    title: string;
}

export interface NavigationState {
    canGoBack: boolean;
    canGoForward: boolean;
    activeIndex: number;
    entries: NavigationEntry[];
}

declare global {
    interface Window {
        electronBrowser?: {
            navigate: (url: string) => Promise<{ success: boolean }>;
            goBack: () => Promise<{ success: boolean }>;
            goForward: () => Promise<{ success: boolean }>;
            getNavigationState?: () => Promise<{ success: boolean; state: NavigationState }>;
            goToHistoryIndex?: (index: number) => Promise<{ success: boolean }>;
            reload: () => Promise<{ success: boolean }>;
            getURL: () => Promise<{ url: string }>;
            updateLayout: (panelWidth: number, toolbarHeight?: number) => Promise<{ success: boolean }>;
            updateCanvasBounds?: (bounds: { x: number; y: number; width: number; height: number }) => Promise<{ success: boolean }>;
            setToolbarHeight?: (height: number) => Promise<{ success: boolean }>;
            setOverlayState?: (id: string, active: boolean) => Promise<{ success: boolean }>;
            onOpenCommandBar?: (callback: () => void) => () => void;
            onCloseCommandBar?: (callback: () => void) => () => void;
            focusActiveTab?: () => Promise<{ success: boolean }>;
            isPrimaryWindow?: () => Promise<{ primary: boolean }>;
            setModalOpen?: (open: boolean) => Promise<{ success: boolean }>;
            toggleDevTools: () => Promise<{ success: boolean; isOpen?: boolean }>;
            createTab: (url?: string, options?: { id?: string; requestId?: string; openerTabId?: string; activation?: 'foreground' | 'background'; targetWindowId?: string; pinned?: boolean; groupId?: string; muted?: boolean }) => Promise<{ success: boolean; tabId: string; error?: string }>;
            closeTab: (tabId: string, options?: { includePinned?: boolean; expectedRevision?: number; applyLastTabPolicy?: boolean; confirmSensitive?: boolean; confirmBeforeUnload?: boolean }) => Promise<{ success: boolean; error?: string }>;
            switchTab: (tabId: string) => Promise<{ success: boolean }>;
            reorderTabs?: (tabIds: string[]) => Promise<{ success: boolean }>;
            reopenClosedTab?: () => Promise<{ success: boolean; tabId?: string }>;
            switchNextTab?: (options?: { cycleByRecentlyUsed?: boolean }) => Promise<{ success: boolean }>;
            switchPreviousTab?: (options?: { cycleByRecentlyUsed?: boolean }) => Promise<{ success: boolean }>;
            switchTabByIndex?: (index: number) => Promise<{ success: boolean }>;
            getTabList: () => Promise<{ tabs: Tab[]; activeTabId: string | null; activeMessages?: import('./ui/ChatPanel').ChatMessage[] }>;
            getTabDomainSnapshot?: (profileId?: string) => Promise<{ success: boolean; snapshot?: any; error?: string }>;
            smokeCrashTab?: (tabId: string) => Promise<{ success: boolean; error?: string }>;
            searchTabs?: (payload: { query: string; limit?: number }) => Promise<{ success: boolean; revision?: number; results?: any[]; error?: string }>;
            duplicateTab?: (tabId: string, options?: { activation?: 'foreground' | 'background' }) => Promise<{ success: boolean; tabId?: string; error?: string }>;
            pinTab?: (tabId: string, pinned: boolean, expectedRevision?: number) => Promise<{ success: boolean; error?: string }>;
            muteTab?: (tabId: string, muted: boolean, expectedRevision?: number) => Promise<{ success: boolean; mediaState?: any; error?: string }>;
            closeOtherTabs?: (tabId: string, options?: { includePinned?: boolean; expectedRevision?: number; confirmSensitive?: boolean; confirmBeforeUnload?: boolean }) => Promise<{ success: boolean; closed: string[]; skipped: string[]; cancelled?: string[]; error?: string }>;
            closeTabsToRight?: (tabId: string, options?: { includePinned?: boolean; expectedRevision?: number; confirmSensitive?: boolean; confirmBeforeUnload?: boolean }) => Promise<{ success: boolean; closed: string[]; skipped: string[]; cancelled?: string[]; error?: string }>;
            closeTabs?: (payload: { tabIds: string[]; includePinned?: boolean; expectedRevision?: number; confirmSensitive?: boolean; confirmBeforeUnload?: boolean }) => Promise<{ success: boolean; closed: string[]; skipped: string[]; cancelled?: string[]; error?: string }>;
            createTabGroup?: (payload: { name: string; color: string; windowId?: string }) => Promise<{ success: boolean; groupId?: string; error?: string }>;
            updateTabGroup?: (groupId: string, updates: { name?: string; color?: string; collapsed?: boolean }) => Promise<{ success: boolean; error?: string }>;
            moveTabToGroup?: (tabId: string, groupId: string | null) => Promise<{ success: boolean; error?: string }>;
            transferTabToWindow?: (tabId: string, targetWindowId: string, expectedRevision?: number) => Promise<{ success: boolean; error?: string }>;
            openTabInNewWindow?: (tabId: string) => Promise<{ success: boolean; error?: string }>;
            getTabMediaState?: (tabId: string) => Promise<{ success: boolean; mediaState?: any; error?: string }>;
            getTabPreferences?: () => Promise<{ success: boolean; preferences?: any; error?: string }>;
            updateTabPreferences?: (updates: any) => Promise<{ success: boolean; preferences?: any; error?: string }>;
            onTabPreviewUpdated?: (callback: (data: { tabId: string; dataUrl: string | null }) => void) => () => void;
            detectBrowsers: () => Promise<{ success: boolean; browsers?: any[] }>;
            importBrowserData: (profile: any) => Promise<{ success: boolean; data?: any; error?: string }>;
            listProviderModels: (provider?: string) => Promise<{ success: boolean; provider?: string; models?: any[]; error?: string }>;
            getEmbeddedModelStatus?: (modelId?: string) => Promise<{ available: boolean; status: 'installed' | 'missing' | 'partial' | 'downloading' | 'verifying' | 'error' }>;
            downloadEmbeddedModel?: (modelId?: string) => Promise<{ success: boolean; status?: 'installed' | 'missing' | 'partial' | 'downloading' | 'verifying' | 'error' }>;
            cancelEmbeddedModelDownload?: (modelId?: string) => Promise<{ success: boolean; status?: 'installed' | 'missing' | 'partial' | 'downloading' | 'verifying' | 'error'; error?: string }>;
            onEmbeddedModelProgress?: (callback: (data: { percentage: number; status: string }) => void) => () => void;
            getRustSidecarStatus?: () => Promise<{ state: string; error?: string; capabilities: string[] }>;
            onRustSidecarStatus?: (callback: (status: { state: string; error?: string; capabilities: string[] }) => void) => () => void;
            getSettings: () => Promise<{ success: boolean; settings?: any; error?: string }>;
            migrateLegacyCredentials?: (values: Record<string, string>) => Promise<{ success: boolean; migrated?: string[] }>;
            updateSettings: (settings: any) => Promise<{ success: boolean; settings?: any; error?: string }>;
            setChatOpen?: (isOpen: boolean) => Promise<{ success: boolean }>;

            // Browser Default Settings & Profiles
            getBrowserSettings?: () => Promise<{ success: boolean; settings?: BrowserDefaultSettings; error?: string }>;
            updateBrowserSettings?: (settings: Omit<Partial<BrowserDefaultSettings>, 'appearance'> & { appearance?: Partial<BrowserDefaultSettings['appearance']> }) => Promise<{ success: boolean; settings?: BrowserDefaultSettings; error?: string }>;
            getCurrentProfile?: () => Promise<{ success: boolean; profile?: ProfileContext; error?: string }>;
            listProfiles?: () => Promise<{ success: boolean; profiles?: ProfileMetadata[]; error?: string }>;
            createProfile?: (data: { name: string; color?: string; avatar?: string }) => Promise<{ success: boolean; profile?: ProfileContext; error?: string }>;
            renameProfile?: (data: { id: string; name: string }) => Promise<{ success: boolean; profile?: ProfileContext; error?: string }>;
            deleteProfile?: (profileId: string) => Promise<ProfileDeletionResult>;
            switchProfile?: (profileId: string) => Promise<{ success: boolean; windowId?: number; message?: string; error?: string }>;
            checkDefaultBrowser?: () => Promise<DefaultBrowserCheckResult>;
            requestSetDefaultBrowser?: () => Promise<DefaultBrowserRequestResult>;

            onTabsUpdated: (callback: (data: { tabs: Tab[]; activeTabId: string | null; activeMessages?: import('./ui/ChatPanel').ChatMessage[] }) => void) => () => void;
            onTabsDelta?: (callback: (data: any) => void) => () => void;
            onTabUpdated: (callback: (data: { id: string; url: string; title: string; favicon?: string; isPinned?: boolean; groupId?: string; snapshot?: any }) => void) => () => void;
            onTabMessagesUpdated: (callback: (data: { tabId: string; messages: any[] }) => void) => () => void;
            onTabLoading: (callback: (data: { tabId: string; isLoading: boolean }) => void) => () => void;
            onTabMediaState?: (callback: (data: { tabId: string; documentGeneration: number; revision: number; audible: boolean; muted: boolean }) => void) => () => void;
            onTabOperationError?: (callback: (data: { code: string; tabId?: string; message: string }) => void) => () => void;
            onNavigationStateChanged?: (callback: (state: NavigationState) => void) => () => void;
            continueTerminalTaskResult?:(reference:import('./tools/terminal_task_results').TerminalResultAcknowledgement)=>Promise<{success:boolean;error?:string}>;
            getOperationalRecoveryInputs?:(reference:import('./tools/operational_recovery_catalog').OperationalRecoveryReference)=>Promise<import('./tools/operational_recovery_catalog').OperationalRecoveryInputsResponse>;
            listOperationalRecoveryTasks?:()=>Promise<import('./tools/operational_recovery_catalog').OperationalRecoveryListResponse>;
            discardOperationalRecoveryTask?:(reference:import('./tools/operational_recovery_catalog').OperationalRecoveryReference)=>Promise<import('./tools/operational_recovery_catalog').OperationalRecoveryDiscardResponse>;
            resumeOperationalRecoveryTask?:(reference:import('./tools/operational_recovery_catalog').OperationalRecoveryReference)=>Promise<import('./tools/operational_recovery_catalog').OperationalRecoveryResumeResponse>;
            reenterOperationalRecoveryTask?:(request:import('./tools/operational_recovery_catalog').OperationalRecoveryReentryRequest)=>Promise<import('./tools/operational_recovery_catalog').OperationalRecoveryResumeResponse>;
            confirmRecoveredTaskDelivery?:(reference:import('./tools/recovered_task_delivery').RecoveredTaskDeliveryReference)=>Promise<{success:boolean}>;
            getTerminalTaskResults?:()=>Promise<import('./tools/terminal_task_results').TerminalResultsResponse>;
            acknowledgeTerminalTaskResult?:(reference:import('./tools/terminal_task_results').TerminalResultAcknowledgement)=>Promise<{success:boolean;error?:string}>;
            onTerminalTaskResultsChanged?:(callback:()=>void)=>()=>void;
            selectChatAttachments: () => Promise<({success: true} & import('./attachments/contracts').AttachmentSelection) | {success: false; error: string}>;
            onChatAttachmentProgress?: (callback:(progress:import('./attachments/contracts').AttachmentProgress)=>void)=>()=>void;
            reviewChatAttachments: (verify?: boolean) => Promise<import('./attachments/contracts').AttachmentReviewResult>;
            setAttachmentPdfMode: (id: string, mode: 'text' | 'visual') => Promise<boolean>;
            chatMedia:(id:string,load:boolean) => Promise<boolean | {mime:string;bytes:Uint8Array<ArrayBuffer>} | undefined>;
            listChatAttachments: () => Promise<import('./attachments/contracts').AttachmentInfo[]>;
            removeChatAttachment: (id: string) => Promise<boolean>;
            sendChat: (input: ChatInput) => Promise<{ success: boolean; error?: string; queued?: boolean }>;
            abortAgent: () => Promise<{ success: boolean }>;
            checkCDP: () => Promise<{ connected: boolean }>;
            getAgentStatus: () => Promise<{ busy: boolean; mode: string; progress?: import('./agents/task_contracts').AgentStatusProgress }>;
            onAgentStatus: (callback: (data: { busy?: boolean; mode?: string; lastAction?: string; progress?: { type?: string; phase?: import('./agents/task_contracts').AssistantPhase; activity?: import('./agents/task_contracts').AgentActivity; round?: number; taskId?: string; reason?: string; stepCount?: number; objectiveRevision?: number; generation?: number; waiting?: boolean } }) => void) => () => void;
            onCdpStatus: (callback: (data: { connected: boolean }) => void) => () => void;
            onPermissionRequest: (callback: (data: import('./agents/agent_permissions').PermissionRequest) => void) => () => void;
            onPermissionSettled: (callback: (data: import('./agents/agent_permissions').ConsentSettlement) => void) => () => void;
            acknowledgePermissionPresentation: (requestId: string) => Promise<{ success: boolean }>;
            resolvePermission: (requestId: string, approved: boolean, reason?: string) => Promise<{ success: boolean }>;

            // Site Permissions & Privacy Controls
            getSitePermissions?: (origin: string) => Promise<{ success: boolean; permissions?: any[]; error?: string }>;
            setSitePermission?: (origin: string, capability: string, decision: string) => Promise<{ success: boolean; error?: string }>;
            revokeSitePermission?: (origin: string, capability: string) => Promise<{ success: boolean; revoked?: boolean; error?: string }>;
            listAllSitePermissions?: () => Promise<{ success: boolean; permissions?: any[]; error?: string }>;
            resolveSitePermissionPrompt?: (requestId: string, decision: 'allow-once' | 'allow-always' | 'deny') => Promise<{ success: boolean; error?: string }>;
            onSitePermissionPrompt?: (callback: (data: { requestId: string; tabId?: string; origin: string; capability: string; description: string }) => void) => () => void;
            onSitePermissionPromptDismissed?: (callback: (data: { requestId: string }) => void) => () => void;
            onSitePermissionStreamRevoked?: (callback: (data: { tabId: string; origin: string; capability: string }) => void) => () => void;

            getPrivacyDataInventory?: () => Promise<{ success: boolean; inventory?: any; error?: string }>;
            clearPrivacyData?: (payload: { origin?: string; categories: string[]; timeframe?: string; preservePreferences?: boolean }) => Promise<{ success: boolean; result?: any; error?: string }>;
            getCookiePolicy?: () => Promise<{ success: boolean; blockThirdPartyCookies: boolean; error?: string }>;
            setCookiePolicy?: (payload: { blockThirdPartyCookies: boolean }) => Promise<{ success: boolean; blockThirdPartyCookies: boolean; error?: string }>;
            openPrivateWindow?: () => Promise<{ success: boolean; error?: string }>;

            // Browser History & Session Recovery
            queryHistory?: (options?: { search?: string; startTime?: number; endTime?: number; limit?: number; cursor?: string }) => Promise<{ success: boolean; result?: { items: any[]; nextCursor?: string; totalCount: number }; error?: string }>;
            deleteHistoryItem?: (urlOrId: string) => Promise<{ success: boolean; error?: string }>;
            deleteHistoryRange?: (startTime: number, endTime: number) => Promise<{ success: boolean; deletedCount: number; error?: string }>;
            clearAllHistory?: (clearRelatedData?: boolean) => Promise<{ success: boolean; clearedCount: number; error?: string }>;

            getRecoverableSession?: () => Promise<{ success: boolean; hasCrash: boolean; snapshot: any }>;
            restoreCrashSession?: () => Promise<{ success: boolean; restoredCount: number; error?: string }>;
            discardCrashSession?: () => Promise<{ success: boolean }>;
            getRecentlyClosedTabs?: () => Promise<{ success: boolean; tabs: any[] }>;
            reopenRecentlyClosedTab?: () => Promise<{ success: boolean; tab: any }>;
            getRecentlyClosedWindows?: () => Promise<{ success: boolean; windows: any[] }>;
            reopenRecentlyClosedWindow?: () => Promise<{ success: boolean; window: any }>;

            // Web Download Management
            queryDownloads?: (options?: DownloadQueryOptions) => Promise<{ success: boolean; result?: DownloadQueryResult; error?: string }>;
            executeDownloadCommand?: (id: string, command: DownloadCommand) => Promise<{ success: boolean; error?: string }>;
            onDownloadUpdated?: (callback: (event: { item: DownloadItemRecord }) => void) => () => void;

            // Omnibox Navigation & Commands
            getNavigationSnapshot?: (tabId?: string) => Promise<{ snapshot: any | null }>;
            getOmniboxSuggestions?: (request: { query: string; sequenceId: number; limit?: number }) => Promise<{ query: string; sequenceId: number; suggestions: any[] }>;
            executeNavigationCommand?: (payload: { command: string; tabId?: string; url?: string }) => Promise<{ success: boolean; command: string; tabId?: string; error?: string }>;
            onNavigationSnapshotChanged?: (callback: (snapshot: any) => void) => () => void;
            onFocusLocation?: (callback: () => void) => () => void;

            // Bookmarks Management
            getBookmarksSnapshot?: () => Promise<{ success: boolean; snapshot?: any; error?: string }>;
            findBookmarkByUrl?: (url: string) => Promise<{ success: boolean; bookmark?: any; isBookmarked: boolean; error?: string }>;
            queryBookmarks?: (queryStr: string) => Promise<{ success: boolean; results: any[]; error?: string }>;
            addBookmark?: (input: any, baseRevision?: number) => Promise<{ success: boolean; revision: number; node?: any; error?: string }>;
            updateBookmark?: (id: string, updates: any, baseRevision?: number) => Promise<{ success: boolean; revision: number; node?: any; error?: string }>;
            removeBookmark?: (id: string, baseRevision?: number) => Promise<{ success: boolean; revision: number; error?: string }>;
            moveBookmark?: (input: any, baseRevision?: number) => Promise<{ success: boolean; revision: number; error?: string }>;
            reorderBookmarks?: (input: any, baseRevision?: number) => Promise<{ success: boolean; revision: number; error?: string }>;
            setBookmarkBarPreferences?: (prefs: any, baseRevision?: number) => Promise<{ success: boolean; revision: number; error?: string }>;
            migrateLegacyBookmarks?: (payload: any) => Promise<{ success: boolean; summary?: any; error?: string }>;
            importBookmarksHtml?: (htmlContent: string) => Promise<{ success: boolean; summary?: any; error?: string }>;
            exportBookmarksHtml?: () => Promise<{ success: boolean; html?: string; error?: string }>;
            saveTabsAsBookmarks?: (payload: { tabIds: string[]; tabs?: any[]; folderTitle?: string; baseRevision?: number }) => Promise<{ success: boolean; revision?: number; nodes?: any[]; omitted?: number; error?: string }>;
            onBookmarksChanged?: (callback: (data: { profileId: string; revision: number }) => void) => () => void;

            // Page Tools (Find, Zoom, Print, Save, Copy, Share)
            findInPage?: (options: { text: string; matchCase?: boolean; forward?: boolean; findNext?: boolean }) => Promise<any>;
            findNext?: (forward?: boolean) => Promise<any>;
            findPrevious?: () => Promise<any>;
            stopFind?: (action?: 'clearSelection' | 'keepSelection' | 'activateSelection') => Promise<any>;
            getZoom?: () => Promise<any>;
            zoomIn?: () => Promise<any>;
            zoomOut?: () => Promise<any>;
            resetZoom?: () => Promise<any>;
            setZoom?: (zoomLevel: number) => Promise<any>;
            print?: (options?: any) => Promise<any>;
            printToPdf?: (options?: any) => Promise<any>;
            savePage?: (options?: any) => Promise<any>;
            copyUrl?: () => Promise<any>;
            sharePage?: (payload?: any) => Promise<any>;
            onFindResult?: (callback: (result: any) => void) => () => void;
            onOpenFind?: (callback: () => void) => () => void;
            onCloseFind?: (callback: () => void) => () => void;
            onZoomChanged?: (callback: (state: any) => void) => () => void;

            minimizeWindow?: () => Promise<{ success: boolean }>;
            maximizeWindow?: () => Promise<{ success: boolean; isMaximized?: boolean }>;
            closeWindow?: () => Promise<{ success: boolean }>;
            isWindowMaximized?: () => Promise<{ isMaximized: boolean }>;
            onWindowMaximizedChanged?: (callback: (isMaximized: boolean) => void) => () => void;

            platform: string;
            isMac: boolean;
        };
        electronPageTools?: {
            findInPage: (options: { text: string; matchCase?: boolean; forward?: boolean; findNext?: boolean }) => Promise<any>;
            findNext: (forward?: boolean) => Promise<any>;
            findPrevious: () => Promise<any>;
            stopFind: (action?: 'clearSelection' | 'keepSelection' | 'activateSelection') => Promise<any>;
            getZoom: () => Promise<any>;
            zoomIn: () => Promise<any>;
            zoomOut: () => Promise<any>;
            resetZoom: () => Promise<any>;
            setZoom: (zoomLevel: number) => Promise<any>;
            print: (options?: any) => Promise<any>;
            printToPdf: (options?: any) => Promise<any>;
            savePage: (options?: any) => Promise<any>;
            copyUrl: () => Promise<any>;
            sharePage: (payload?: any) => Promise<any>;
            onFindResult: (callback: (result: any) => void) => () => void;
            onOpenFind: (callback: () => void) => () => void;
            onCloseFind: (callback: () => void) => () => void;
            onZoomChanged: (callback: (state: any) => void) => () => void;
        };
    }
}



export { };
