import { faker } from '@faker-js/faker';
import { v4 as uuid } from 'uuid';
import type { Account, Payment, Card, Loan, RepaymentScheduleEntry, Customer } from './types.js';

faker.seed(42);

const CURRENCIES = ['EUR', 'USD', 'GBP', 'SEK', 'NOK', 'CHF'];
const COUNTRIES = ['DE', 'FR', 'ES', 'IT', 'SE', 'NO', 'FI', 'NL', 'BE', 'AT'];

function generateIBAN(country: string): string {
  const code = country.slice(0, 2).toUpperCase();
  const check = faker.string.numeric(2);
  const bban = faker.string.numeric(20);
  return `${code}${check}${bban}`;
}

function generateBBAN(): string {
  return faker.string.numeric(20);
}

export function generateCustomers(count: number): Customer[] {
  return Array.from({ length: count }, () => {
    const id = uuid();
    const kycStatus = faker.helpers.weightedArrayElement([
      { value: 'verified' as const, weight: 80 },
      { value: 'pending' as const, weight: 15 },
      { value: 'rejected' as const, weight: 5 },
    ]);
    return {
      id,
      firstName: faker.person.firstName(),
      lastName: faker.person.lastName(),
      email: faker.internet.email(),
      phone: faker.phone.number(),
      dateOfBirth: faker.date.birthdate({ min: 18, max: 80, mode: 'age' }).toISOString().split('T')[0]!,
      address: {
        street: faker.location.streetAddress(),
        city: faker.location.city(),
        postalCode: faker.location.zipCode(),
        country: faker.helpers.arrayElement(COUNTRIES),
      },
      kycStatus,
      kycVerifiedAt: kycStatus === 'verified' ? faker.date.past({ years: 2 }).toISOString() : null,
      createdAt: faker.date.past({ years: 5 }).toISOString(),
    };
  });
}

export function generateAccounts(customers: Customer[], accountsPerCustomer: number = 2): Account[] {
  const accounts: Account[] = [];
  for (const customer of customers) {
    const count = faker.number.int({ min: 1, max: accountsPerCustomer + 1 });
    for (let i = 0; i < count; i++) {
      const country = customer.address.country;
      const currency = faker.helpers.arrayElement(CURRENCIES);
      accounts.push({
        id: uuid(),
        customerId: customer.id,
        iban: generateIBAN(country),
        bban: generateBBAN(),
        currency,
        balance: parseFloat(faker.finance.amount({ min: 100, max: 500000, dec: 2 })),
        availableBalance: parseFloat(faker.finance.amount({ min: 50, max: 400000, dec: 2 })),
        accountType: faker.helpers.arrayElement(['checking', 'savings', 'business']),
        status: faker.helpers.weightedArrayElement([
          { value: 'active' as const, weight: 90 },
          { value: 'frozen' as const, weight: 7 },
          { value: 'closed' as const, weight: 3 },
        ]),
        name: faker.helpers.arrayElement([
          'Main Account', 'Savings', 'Business', 'Joint Account', 'Investment',
        ]),
        openedDate: faker.date.past({ years: 10 }).toISOString().split('T')[0]!,
      });
    }
  }
  return accounts;
}

export function generatePayments(accounts: Account[], count: number): Payment[] {
  return Array.from({ length: count }, () => {
    const debitAccount = faker.helpers.arrayElement(accounts);
    const status = faker.helpers.weightedArrayElement([
      { value: 'completed' as const, weight: 70 },
      { value: 'pending' as const, weight: 15 },
      { value: 'processing' as const, weight: 8 },
      { value: 'failed' as const, weight: 5 },
      { value: 'requires_confirmation' as const, weight: 2 },
    ]);
    const createdAt = faker.date.recent({ days: 90 }).toISOString();
    return {
      id: uuid(),
      debitAccountId: debitAccount.id,
      creditAccountId: uuid(),
      creditorIban: generateIBAN(faker.helpers.arrayElement(COUNTRIES)),
      creditorName: faker.person.fullName(),
      amount: parseFloat(faker.finance.amount({ min: 1, max: 50000, dec: 2 })),
      currency: debitAccount.currency,
      reference: faker.finance.transactionDescription(),
      status,
      createdAt,
      executedAt: status === 'completed' ? faker.date.between({ from: createdAt, to: new Date() }).toISOString() : null,
      failureReason: status === 'failed' ? faker.helpers.arrayElement([
        'Insufficient funds', 'Invalid IBAN', 'Beneficiary bank unavailable', 'Compliance hold',
      ]) : null,
    };
  });
}

export function generateCards(accounts: Account[], customers: Customer[]): Card[] {
  const cards: Card[] = [];
  for (const account of accounts) {
    if (account.status !== 'active') continue;
    const cardCount = faker.number.int({ min: 0, max: 2 });
    for (let i = 0; i < cardCount; i++) {
      const fullNumber = faker.finance.creditCardNumber();
      cards.push({
        id: uuid(),
        accountId: account.id,
        customerId: account.customerId,
        cardNumber: fullNumber,
        maskedNumber: `****${fullNumber.slice(-4)}`,
        cardType: faker.helpers.arrayElement(['debit', 'credit']),
        brand: faker.helpers.arrayElement(['visa', 'mastercard']),
        expiryDate: faker.date.future({ years: 4 }).toISOString().slice(0, 7),
        status: faker.helpers.weightedArrayElement([
          { value: 'active' as const, weight: 85 },
          { value: 'blocked' as const, weight: 10 },
          { value: 'expired' as const, weight: 5 },
        ]),
        dailyLimit: faker.helpers.arrayElement([500, 1000, 2000, 5000, 10000]),
        monthlyLimit: faker.helpers.arrayElement([5000, 10000, 20000, 50000]),
      });
    }
  }
  return cards;
}

export function generateLoans(customers: Customer[], accounts: Account[]): Loan[] {
  const loans: Loan[] = [];
  for (const customer of customers) {
    if (Math.random() > 0.4) continue;
    const customerAccounts = accounts.filter(a => a.customerId === customer.id);
    if (customerAccounts.length === 0) continue;
    const account = faker.helpers.arrayElement(customerAccounts);
    const principal = parseFloat(faker.finance.amount({ min: 5000, max: 500000, dec: 2 }));
    const rate = parseFloat((Math.random() * 8 + 1).toFixed(2));
    const startDate = faker.date.past({ years: 5 });
    const endDate = new Date(startDate);
    endDate.setFullYear(endDate.getFullYear() + faker.helpers.arrayElement([3, 5, 10, 15, 20, 30]));
    loans.push({
      id: uuid(),
      customerId: customer.id,
      accountId: account.id,
      loanType: faker.helpers.arrayElement(['personal', 'mortgage', 'business', 'auto']),
      principalAmount: principal,
      outstandingAmount: parseFloat((principal * (Math.random() * 0.8 + 0.1)).toFixed(2)),
      interestRate: rate,
      currency: account.currency,
      startDate: startDate.toISOString().split('T')[0]!,
      endDate: endDate.toISOString().split('T')[0]!,
      status: faker.helpers.weightedArrayElement([
        { value: 'active' as const, weight: 80 },
        { value: 'paid_off' as const, weight: 15 },
        { value: 'defaulted' as const, weight: 5 },
      ]),
      monthlyPayment: parseFloat((principal / 120 * (1 + rate / 100)).toFixed(2)),
    });
  }
  return loans;
}

export function generateRepaymentSchedule(loan: Loan): RepaymentScheduleEntry[] {
  const entries: RepaymentScheduleEntry[] = [];
  const startDate = new Date(loan.startDate);
  const totalInstallments = 12;
  const monthlyPrincipal = loan.principalAmount / totalInstallments;
  const monthlyInterest = (loan.principalAmount * loan.interestRate / 100) / 12;

  for (let i = 0; i < totalInstallments; i++) {
    const dueDate = new Date(startDate);
    dueDate.setMonth(dueDate.getMonth() + i + 1);
    const isPast = dueDate < new Date();
    entries.push({
      installmentNumber: i + 1,
      dueDate: dueDate.toISOString().split('T')[0]!,
      principal: parseFloat(monthlyPrincipal.toFixed(2)),
      interest: parseFloat(monthlyInterest.toFixed(2)),
      totalAmount: parseFloat((monthlyPrincipal + monthlyInterest).toFixed(2)),
      status: isPast ? (Math.random() > 0.05 ? 'paid' : 'overdue') : 'pending',
    });
  }
  return entries;
}

export interface BankDataSet {
  customers: Customer[];
  accounts: Account[];
  payments: Payment[];
  cards: Card[];
  loans: Loan[];
}

export function generateBankData(seed: number): BankDataSet {
  faker.seed(seed);
  const customers = generateCustomers(20);
  const accounts = generateAccounts(customers, 3);
  const payments = generatePayments(accounts, 100);
  const cards = generateCards(accounts, customers);
  const loans = generateLoans(customers, accounts);
  return { customers, accounts, payments, cards, loans };
}
