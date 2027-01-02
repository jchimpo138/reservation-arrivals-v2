import { inject, Service } from '@angular/core';
import { httpsCallable } from 'firebase/functions';
import type {
  CancelMagicLinksRequest,
  CancelMagicLinksResponse,
  CreateMagicLinkRequest,
  CreateMagicLinkResponse,
  RedeemMagicLinkRequest,
  RedeemMagicLinkResponse,
} from '../../../shared/flight-info.schema';
import { FIREBASE_SERVICES } from './firebase-client';

export interface GeneratedMagicLink {
  readonly code: string;
  readonly url: string;
}

@Service()
export class MagicLinkService {
  private readonly firebase = inject(FIREBASE_SERVICES);

  async createMagicLink(legID: string): Promise<GeneratedMagicLink> {
    const callable = httpsCallable<CreateMagicLinkRequest, CreateMagicLinkResponse>(
      this.firebase.functions,
      'createMagicLink',
    );
    const result = await callable({ legID });
    const { code } = result.data;
    // Browsers never send what comes after #, so the code can't end up in a server's logs
    const url = `${window.location.origin}/magic-link#${code}`;
    return { code, url };
  }

  /** Every link of the trip stops working, and whoever used one is signed out. */
  async cancelMagicLinks(legID: string): Promise<void> {
    const callable = httpsCallable<CancelMagicLinksRequest, CancelMagicLinksResponse>(
      this.firebase.functions,
      'cancelMagicLinks',
    );
    await callable({ legID });
  }

  async redeemMagicLink(code: string, confirmSwitch = false): Promise<RedeemMagicLinkResponse> {
    const callable = httpsCallable<RedeemMagicLinkRequest, RedeemMagicLinkResponse>(
      this.firebase.functions,
      'redeemMagicLink',
    );
    const result = await callable({ code, confirmSwitch });
    return result.data;
  }
}
