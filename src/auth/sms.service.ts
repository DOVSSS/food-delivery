import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export type SmsMode = 'sms' | 'call' | 'callcheck';

export type CallCheckStatus = 'pending' | 'confirmed' | 'expired';

export interface CallCheck {
  checkId: string;
  callPhone: string;
  callPhonePretty: string;
  callPhone2?: string;
  callPhone2Pretty?: string;
}

const DEV_CHECK_ID = 'dev';

@Injectable()
export class SmsService {
  private readonly logger = new Logger(SmsService.name);

  constructor(private config: ConfigService) {}

  get mode(): SmsMode {
    const mode = this.config.get<string>('SMSRU_MODE');
    return mode === 'call' || mode === 'callcheck' ? mode : 'sms';
  }

  private get apiId(): string | undefined {
    const apiId = this.config.get<string>('SMSRU_API_ID');
    if (!apiId && process.env.NODE_ENV === 'production') {
      throw new ServiceUnavailableException('Вход по телефону временно недоступен, попробуйте позже');
    }
    return apiId;
  }

  /**
   * Отправляет код на номер. В режиме `call` SMS.ru сам генерирует код
   * (последние 4 цифры входящего номера) — его и возвращаем.
   */
  async sendCode(phone: string, code: string, ip: string): Promise<string> {
    const apiId = this.apiId;
    if (!apiId) {
      this.logger.warn(`SMSRU_API_ID не задан, код для ${phone}: ${code}`);
      return code;
    }

    try {
      if (this.mode === 'call') {
        const params = new URLSearchParams({ api_id: apiId, phone, ip, json: '1' });
        const res = await fetch(`https://sms.ru/code/call?${params}`);
        const data: any = await res.json();
        if (data?.status !== 'OK' || !data?.code) {
          this.logger.error(`sms.ru call failed: ${JSON.stringify(data)}`);
          throw new Error('call failed');
        }
        return String(data.code);
      }

      const params = new URLSearchParams({
        api_id: apiId,
        to: phone,
        msg: `Код для входа в DZU: ${code}`,
        json: '1',
      });
      const from = this.config.get<string>('SMSRU_FROM');
      if (from) params.set('from', from);

      const res = await fetch(`https://sms.ru/sms/send?${params}`);
      const data: any = await res.json();
      const status = data?.sms?.[phone]?.status;
      if (data?.status !== 'OK' || status !== 'OK') {
        this.logger.error(`sms.ru send failed: ${JSON.stringify(data)}`);
        throw new Error('sms failed');
      }
      return code;
    } catch {
      throw new ServiceUnavailableException('Не удалось отправить код, попробуйте позже');
    }
  }

  /** Пользователь сам звонит на выданный номер; SMS.ru сбрасывает звонок и подтверждает номер. */
  async startCallCheck(phone: string, ip: string): Promise<CallCheck> {
    const apiId = this.apiId;
    if (!apiId) {
      this.logger.warn(`SMSRU_API_ID не задан, проверка звонком для ${phone} будет подтверждена автоматически`);
      return { checkId: DEV_CHECK_ID, callPhone: '+70000000000', callPhonePretty: '+7 (000) 000-0000' };
    }

    try {
      const params = new URLSearchParams({ api_id: apiId, phone, json: '1' });
      if (ip) params.set('ip', ip);
      const res = await fetch(`https://sms.ru/callcheck/add?${params}`);
      const data: any = await res.json();
      if (data?.status !== 'OK' || !data?.check_id || !data?.call_phone) {
        this.logger.error(`sms.ru callcheck/add failed: ${JSON.stringify(data)}`);
        throw new Error('callcheck failed');
      }
      return {
        checkId: String(data.check_id),
        callPhone: data.call_phone,
        callPhonePretty: data.call_phone_pretty ?? data.call_phone,
        callPhone2: data.call_phone2 || undefined,
        callPhone2Pretty: data.call_phone2_pretty || data.call_phone2 || undefined,
      };
    } catch {
      throw new ServiceUnavailableException('Не удалось начать проверку, попробуйте позже');
    }
  }

  async getCallCheckStatus(checkId: string): Promise<CallCheckStatus> {
    const apiId = this.apiId;
    if (!apiId && checkId === DEV_CHECK_ID) return 'confirmed';

    try {
      const params = new URLSearchParams({ api_id: apiId ?? '', check_id: checkId, json: '1' });
      const res = await fetch(`https://sms.ru/callcheck/status?${params}`);
      const data: any = await res.json();
      if (data?.status !== 'OK') {
        this.logger.error(`sms.ru callcheck/status failed: ${JSON.stringify(data)}`);
        throw new Error('callcheck status failed');
      }
      const status = String(data.check_status);
      if (status === '401') return 'confirmed';
      if (status === '402') return 'expired';
      return 'pending';
    } catch {
      throw new ServiceUnavailableException('Не удалось проверить звонок, попробуйте позже');
    }
  }
}
