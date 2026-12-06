import { Injectable, Logger } from '@nestjs/common';

export interface PushSound {
  channelId: string;
  sound: string;
}

// Канал и звук создаются в courier-app (utils/notifications.ts, assets/sounds/new_order.wav)
export const COURIER_NEW_ORDER_SOUND: PushSound = {
  channelId: 'new-orders',
  sound: 'new_order.wav',
};

// Канал и звук создаются в restaurant-app (utils/notifications.ts, assets/sounds/restaurant_bell.wav)
export const RESTAURANT_NEW_ORDER_SOUND: PushSound = {
  channelId: 'restaurant-new-orders',
  sound: 'restaurant_bell.wav',
};

const DEFAULT_SOUND: PushSound = { channelId: 'orders', sound: 'default' };

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  async sendPushNotification(
    pushToken: string,
    title: string,
    body: string,
    data?: object,
    pushSound: PushSound = DEFAULT_SOUND,
  ): Promise<void> {
    try {
      const response = await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
        },
        body: JSON.stringify({
          to: pushToken,
          sound: pushSound.sound,
          title,
          body,
          data: data || {},
          channelId: pushSound.channelId,
          priority: 'high',
        }),
      });

      const result = await response.json();
      this.logger.log(`Push sent: ${JSON.stringify(result)}`);
    } catch (error) {
      this.logger.error(`Push failed: ${error}`);
    }
  }

  async sendToMany(
    pushTokens: string[],
    title: string,
    body: string,
    data?: object,
    pushSound?: PushSound,
  ): Promise<void> {
    await Promise.all(
      pushTokens.map(token => this.sendPushNotification(token, title, body, data, pushSound))
    );
  }

  /** Массовая рассылка батчами по 100 (лимит Expo Push API). */
  async sendBroadcastToTokens(
    pushTokens: string[],
    title: string,
    body: string,
    pushSound: PushSound = DEFAULT_SOUND,
  ): Promise<{ attempted: number; errors: number }> {
    const unique = [...new Set(pushTokens.filter(Boolean))];
    if (unique.length === 0) {
      return { attempted: 0, errors: 0 };
    }

    const chunkSize = 100;
    let errors = 0;

    for (let i = 0; i < unique.length; i += chunkSize) {
      const chunk = unique.slice(i, i + chunkSize);
      const messages = chunk.map(to => ({
        to,
        sound: pushSound.sound,
        title,
        body,
        data: { type: 'broadcast' },
        channelId: pushSound.channelId,
        priority: 'high' as const,
      }));

      try {
        const response = await fetch('https://exp.host/--/api/v2/push/send', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify(messages),
        });

        const result = await response.json();
        if (Array.isArray(result.data)) {
          errors += result.data.filter(
            (ticket: { status?: string }) => ticket.status === 'error',
          ).length;
        } else if (!response.ok) {
          errors += chunk.length;
        }
      } catch (error) {
        errors += chunk.length;
        this.logger.error(`Broadcast chunk failed: ${error}`);
      }
    }

    return { attempted: unique.length, errors };
  }
}
