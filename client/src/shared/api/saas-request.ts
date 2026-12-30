import axios from 'axios';

import type { AxiosRequestConfig } from 'axios';

const http = axios.create({ headers: { 'X-SaaS-Client': '1' } });
export async function saasRequest<T>(
  config: AxiosRequestConfig,
  options?: AxiosRequestConfig,
): Promise<T> {
  try {
    return (await http.request<T>({ ...config, ...options })).data;
  } catch (error) {
    if (axios.isAxiosError(error) && error.response) {
      throw Object.assign(new Error('Workspace request failed'), {
        status: error.response.status,
        code: error.response.data?.error?.code,
      });
    }
    throw error;
  }
}
