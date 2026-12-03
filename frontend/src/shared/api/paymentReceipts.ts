import { api } from "./base";
import type {
  CreatePaymentReceiptDto,
  MergePaymentReceiptDto,
  PaymentCandidatesPage,
  PaymentCandidatesQuery,
  PaymentReceipt,
  PaymentReceiptMutationResult,
  SplitPaymentReceiptDto,
  SplitPaymentReceiptResult,
  UpdatePaymentReceiptDto,
  VoidPaymentReceiptDto,
} from "../types";

const receiptsUrl = "/payment-receipts";

export const paymentReceiptsApi = {
  getCandidates: async (params: PaymentCandidatesQuery): Promise<PaymentCandidatesPage> =>
    (await api.get<PaymentCandidatesPage>(`${receiptsUrl}/lessons`, { params })).data,
  getById: async (id: string): Promise<PaymentReceipt> =>
    (await api.get<PaymentReceipt>(`${receiptsUrl}/${id}`)).data,
  create: async (input: CreatePaymentReceiptDto): Promise<PaymentReceiptMutationResult> =>
    (await api.post<PaymentReceiptMutationResult>(receiptsUrl, input)).data,
  merge: async (input: MergePaymentReceiptDto): Promise<PaymentReceiptMutationResult> =>
    (await api.post<PaymentReceiptMutationResult>(`${receiptsUrl}/merge`, input)).data,
  update: async (
    id: string,
    input: UpdatePaymentReceiptDto
  ): Promise<PaymentReceiptMutationResult> =>
    (await api.patch<PaymentReceiptMutationResult>(`${receiptsUrl}/${id}`, input)).data,
  split: async (id: string, input: SplitPaymentReceiptDto): Promise<SplitPaymentReceiptResult> =>
    (await api.post<SplitPaymentReceiptResult>(`${receiptsUrl}/${id}/split`, input)).data,
  voidReceipt: async (
    id: string,
    input: VoidPaymentReceiptDto
  ): Promise<PaymentReceiptMutationResult> =>
    (await api.post<PaymentReceiptMutationResult>(`${receiptsUrl}/${id}/void`, input)).data,
};
