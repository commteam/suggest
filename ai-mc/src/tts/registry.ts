import type { TTSProviderId } from '@shared/types';
import type { SecretReader, TTSProvider } from './types';
import { AzureProvider } from './azure';
import { SapiProvider } from './sapi';
import { ClovaProvider, ElevenLabsProvider, GoogleProvider } from './cloud';
import { MockProvider } from './mock';

export function createProviders(secrets: SecretReader): Record<TTSProviderId, TTSProvider> {
  return {
    azure: new AzureProvider(secrets),
    sapi: new SapiProvider(),
    elevenlabs: new ElevenLabsProvider(secrets),
    google: new GoogleProvider(secrets),
    clova: new ClovaProvider(secrets),
    mock: new MockProvider(),
  };
}

export { AzureProvider, SapiProvider };
