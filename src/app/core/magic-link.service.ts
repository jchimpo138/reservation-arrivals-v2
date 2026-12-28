import { inject, Injectable } from '@angular/core';
import { httpsCallable } from 'firebase/functions';
import type {
  CreateMagicLinkRequest,
  CreateMagicLinkResponse,
  RedeemMagicLinkRequest,
  RedeemMagicLinkResponse,
} from '../../../shared/flight-info.schema';
import { FIREBASE_SERVICES } from './firebase-client';

export interface GeneratedMagicLink {
  readonly code: string;
  readonly expiresAt: string;
  readonly url: string;
}

@Injectable({ providedIn: 'root' })
export class MagicLinkService {
  private readonly firebase = inject(FIREBASE_SERVICES);

  async createMagicLink(legID: string): Promise<GeneratedMagicLink> {
    const callable = httpsCallable<CreateMagicLinkRequest, CreateMagicLinkResponse>(
      this.firebase.functions,
      'createMagicLink'
    );
    const result = await callable({ legID });
    const { code, expiresAt } = result.data;
    const url = `${window.location.origin}/magic-link?code=${encodeURIComponent(code)}`;
    return { code, expiresAt, url };
  }

  async redeemMagicLink(
    code: string,
    confirmSwitch = false
  ): Promise<RedeemMagicLinkResponse> {
    const callable = httpsCallable<RedeemMagicLinkRequest, RedeemMagicLinkResponse>(
      this.firebase.functions,
      'redeemMagicLink'
    );
    const result = await callable({ code, confirmSwitch });
    return result.data;
  }
}
