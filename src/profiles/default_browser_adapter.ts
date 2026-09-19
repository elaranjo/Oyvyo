import { app } from 'electron';

export type DefaultBrowserStatus =
  | 'is-default'
  | 'not-default'
  | 'unsupported'
  | 'requires-external-confirmation';

export interface DefaultBrowserCheckResult {
  status: DefaultBrowserStatus;
  isDefault: boolean;
  platform: string;
  message?: string;
}

export interface DefaultBrowserRequestResult {
  success: boolean;
  status: DefaultBrowserStatus;
  message?: string;
}

export interface PlatformDefaultBrowserHook {
  isDefaultProtocolClient(protocol: string): boolean;
  setAsDefaultProtocolClient(protocol: string): boolean;
  platform: NodeJS.Platform;
}

/**
 * Adapter for checking and requesting default browser status across platforms.
 * Adheres to specification: never pretends success when external confirmation or rejection occurs.
 */
export class DefaultBrowserAdapter {
  private hook: PlatformDefaultBrowserHook;

  constructor(customHook?: PlatformDefaultBrowserHook) {
    this.hook = customHook ?? {
      isDefaultProtocolClient: (protocol: string) => {
        if (typeof app !== 'undefined' && app?.isDefaultProtocolClient) {
          return app.isDefaultProtocolClient(protocol);
        }
        return false;
      },
      setAsDefaultProtocolClient: (protocol: string) => {
        if (typeof app !== 'undefined' && app?.setAsDefaultProtocolClient) {
          return app.setAsDefaultProtocolClient(protocol);
        }
        return false;
      },
      platform: process.platform,
    };
  }

  public async checkStatus(protocol: string = 'http'): Promise<DefaultBrowserCheckResult> {
    const platform = this.hook.platform;

    try {
      const isDefault = this.hook.isDefaultProtocolClient(protocol);
      if (isDefault) {
        return {
          status: 'is-default',
          isDefault: true,
          platform,
        };
      }

      return {
        status: 'not-default',
        isDefault: false,
        platform,
      };
    } catch (error: any) {
      return {
        status: 'unsupported',
        isDefault: false,
        platform,
        message: `Could not check default browser status: ${error?.message || error}`,
      };
    }
  }

  public async requestSetDefault(protocol: string = 'http'): Promise<DefaultBrowserRequestResult> {
    const platform = this.hook.platform;

    try {
      const isAlreadyDefault = this.hook.isDefaultProtocolClient(protocol);
      if (isAlreadyDefault) {
        return {
          success: true,
          status: 'is-default',
          message: 'Already the default browser.',
        };
      }

      const result = this.hook.setAsDefaultProtocolClient(protocol);

      // On macOS and Windows 10+, setAsDefaultProtocolClient returns true or requests system handler,
      // but confirmation may be deferred or required in system settings
      if (platform === 'darwin') {
        // macOS may show a system prompt dialog
        const nowDefault = this.hook.isDefaultProtocolClient(protocol);
        return {
          success: result,
          status: nowDefault ? 'is-default' : 'requires-external-confirmation',
          message: nowDefault ? undefined : 'Please confirm default browser setting in macOS system prompt.',
        };
      }

      if (platform === 'win32') {
        // Windows 10/11 requires user confirmation in Default Apps settings
        const nowDefault = this.hook.isDefaultProtocolClient(protocol);
        return {
          success: result,
          status: nowDefault ? 'is-default' : 'requires-external-confirmation',
          message: nowDefault ? undefined : 'Windows requires selecting default browser in System Settings.',
        };
      }

      // Linux / other platforms
      const nowDefault = this.hook.isDefaultProtocolClient(protocol);
      return {
        success: result && nowDefault,
        status: nowDefault ? 'is-default' : 'not-default',
        message: nowDefault ? undefined : 'Could not set as default browser.',
      };
    } catch (error: any) {
      return {
        success: false,
        status: 'unsupported',
        message: `Platform does not support automated default browser change: ${error?.message || error}`,
      };
    }
  }
}

export const defaultBrowserAdapter = new DefaultBrowserAdapter();
