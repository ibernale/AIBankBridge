export interface Account {
  id: string;
  customerId: string;
  iban: string;
  bban: string;
  currency: string;
  balance: number;
  availableBalance: number;
  accountType: 'checking' | 'savings' | 'business';
  status: 'active' | 'frozen' | 'closed';
  name: string;
  openedDate: string;
}

export interface Payment {
  id: string;
  debitAccountId: string;
  creditAccountId: string;
  creditorIban: string;
  creditorName: string;
  amount: number;
  currency: string;
  reference: string;
  status: 'pending' | 'processing' | 'completed' | 'failed' | 'requires_confirmation';
  createdAt: string;
  executedAt: string | null;
  failureReason: string | null;
}

export interface Card {
  id: string;
  accountId: string;
  customerId: string;
  cardNumber: string;
  maskedNumber: string;
  cardType: 'debit' | 'credit';
  brand: 'visa' | 'mastercard';
  expiryDate: string;
  status: 'active' | 'blocked' | 'expired';
  dailyLimit: number;
  monthlyLimit: number;
}

export interface Loan {
  id: string;
  customerId: string;
  accountId: string;
  loanType: 'personal' | 'mortgage' | 'business' | 'auto';
  principalAmount: number;
  outstandingAmount: number;
  interestRate: number;
  currency: string;
  startDate: string;
  endDate: string;
  status: 'active' | 'paid_off' | 'defaulted';
  monthlyPayment: number;
}

export interface RepaymentScheduleEntry {
  installmentNumber: number;
  dueDate: string;
  principal: number;
  interest: number;
  totalAmount: number;
  status: 'paid' | 'pending' | 'overdue';
}

export interface Customer {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  dateOfBirth: string;
  address: {
    street: string;
    city: string;
    postalCode: string;
    country: string;
  };
  kycStatus: 'verified' | 'pending' | 'rejected';
  kycVerifiedAt: string | null;
  createdAt: string;
}

export interface BankConfig {
  name: string;
  port: number;
  latencyMin: number;
  latencyMax: number;
  failureRate: number;
  rateLimitPerMinute: number;
}
