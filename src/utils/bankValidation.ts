export interface BankFieldConfig {
  countryCode: string;
  countryName: string;
  accountLabel: string;
  accountPlaceholder: string;
  accountHint: string;
  codeLabel: string;
  codePlaceholder: string;
  codeHint: string;
  supportsUpi: boolean;
}

const IBAN_LENGTHS: Record<string, number> = {
  AE: 23,
  SA: 24,
  DE: 22,
  FR: 27,
  IT: 27,
  ES: 24,
  NL: 18,
  QA: 29,
  KW: 30,
  OM: 23,
  BH: 22,
  TR: 26,
  EG: 29,
  PK: 24,
};

const COUNTRY_NAMES: Record<string, string> = {
  IN: 'India',
  BD: 'Bangladesh',
  US: 'United States',
  GB: 'United Kingdom',
  AU: 'Australia',
  CA: 'Canada',
  SG: 'Singapore',
  AE: 'United Arab Emirates',
  SA: 'Saudi Arabia',
  DE: 'Germany',
  FR: 'France',
  IT: 'Italy',
  ES: 'Spain',
  NL: 'Netherlands',
  QA: 'Qatar',
  KW: 'Kuwait',
  OM: 'Oman',
  BH: 'Bahrain',
  TR: 'Turkey',
  EG: 'Egypt',
  PK: 'Pakistan',
};

export function getBankFieldConfig(countryCode?: string): BankFieldConfig {
  const code = (countryCode || 'IN').toUpperCase();
  const countryName = COUNTRY_NAMES[code] || code;

  if (code === 'IN') {
    return {
      countryCode: 'IN',
      countryName: 'India',
      accountLabel: 'Bank Account Number (9–18 digits)',
      accountPlaceholder: 'e.g. 309812345678',
      accountHint: 'Enter digits only (9 to 18 digits) as shown on your passbook.',
      codeLabel: 'IFSC Code (11 characters)',
      codePlaceholder: 'e.g. SBIN0001234',
      codeHint: '4 letters + 0 + 6 alphanumeric characters (e.g. HDFC0000123).',
      supportsUpi: true,
    };
  }

  if (code === 'BD') {
    return {
      countryCode: 'BD',
      countryName: 'Bangladesh',
      accountLabel: 'Bank Account Number (10–17 digits)',
      accountPlaceholder: 'e.g. 1234567890123',
      accountHint: 'Enter 10 to 17 digits (numeric only).',
      codeLabel: 'Routing Number (9 digits) or SWIFT',
      codePlaceholder: 'e.g. 090271234 or DBBLBDDH',
      codeHint: '9-digit Bangladesh Bank routing number or 8/11-char SWIFT code.',
      supportsUpi: false,
    };
  }

  if (code === 'US') {
    return {
      countryCode: 'US',
      countryName: 'United States',
      accountLabel: 'Account Number (4–17 digits)',
      accountPlaceholder: 'e.g. 000123456789',
      accountHint: 'Numeric checking or savings account number.',
      codeLabel: 'ABA Routing Number (9 digits)',
      codePlaceholder: 'e.g. 021000021',
      codeHint: '9-digit US bank routing number (validated with checksum).',
      supportsUpi: false,
    };
  }

  if (code === 'GB') {
    return {
      countryCode: 'GB',
      countryName: 'United Kingdom',
      accountLabel: 'UK Account Number (8 digits)',
      accountPlaceholder: 'e.g. 12345678',
      accountHint: 'Exactly 8 digits.',
      codeLabel: 'Sort Code (6 digits)',
      codePlaceholder: 'e.g. 12-34-56',
      codeHint: '6-digit UK sort code (e.g. 12-34-56 or 123456).',
      supportsUpi: false,
    };
  }

  if (code === 'AU') {
    return {
      countryCode: 'AU',
      countryName: 'Australia',
      accountLabel: 'Account Number (6–10 digits)',
      accountPlaceholder: 'e.g. 12345678',
      accountHint: '6 to 10 numeric digits.',
      codeLabel: 'BSB Number (6 digits)',
      codePlaceholder: 'e.g. 062-000',
      codeHint: '6-digit Australian BSB code.',
      supportsUpi: false,
    };
  }

  if (code === 'CA') {
    return {
      countryCode: 'CA',
      countryName: 'Canada',
      accountLabel: 'Account Number (7–12 digits)',
      accountPlaceholder: 'e.g. 1234567',
      accountHint: '7 to 12 numeric digits.',
      codeLabel: 'Transit + Institution No. (8–9 digits)',
      codePlaceholder: 'e.g. 00123001',
      codeHint: '5-digit transit number + 3-digit institution number.',
      supportsUpi: false,
    };
  }

  if (IBAN_LENGTHS[code]) {
    const len = IBAN_LENGTHS[code];
    return {
      countryCode: code,
      countryName,
      accountLabel: `IBAN (${code}, ${len} characters)`,
      accountPlaceholder: `e.g. ${code}... (${len} chars)`,
      accountHint: `Must start with ${code} and be exactly ${len} letters/digits (no spaces needed).`,
      codeLabel: 'SWIFT / BIC Code (8 or 11 characters)',
      codePlaceholder: 'e.g. EBILAEADXXX',
      codeHint: '8 or 11 character international SWIFT/BIC code.',
      supportsUpi: false,
    };
  }

  return {
    countryCode: code,
    countryName,
    accountLabel: 'Bank Account Number / IBAN',
    accountPlaceholder: 'Account number or IBAN',
    accountHint: '6 to 34 alphanumeric characters (must contain digits).',
    codeLabel: 'SWIFT / BIC Code (8 or 11 characters)',
    codePlaceholder: 'e.g. BOFAUS3N or BARCGB22',
    codeHint: '8 or 11 character bank SWIFT/BIC code.',
    supportsUpi: false,
  };
}

function isValidSwiftBic(code: string): boolean {
  return /^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(code);
}

function isValidUsRouting(routing: string): boolean {
  if (!/^\d{9}$/.test(routing)) return false;
  const d = routing.split('').map(Number);
  const sum = 3 * (d[0] + d[3] + d[6]) + 7 * (d[1] + d[4] + d[7]) + (d[2] + d[5] + d[8]);
  return sum > 0 && sum % 10 === 0;
}

export interface BankValidationInput {
  country: string;
  bankAccountHolder: string;
  bankName: string;
  accountNumber: string;
  confirmAccountNumber?: string;
  ifscCode: string;
  upiId?: string;
}

export interface BankValidationResult {
  valid: boolean;
  error?: string;
  sanitized?: {
    country: string;
    bankAccountHolder: string;
    bankName: string;
    accountNumber: string;
    ifscCode: string;
    upiId?: string;
  };
}

export function validateCountryBankDetails(input: BankValidationInput): BankValidationResult {
  const country = (input.country || 'IN').trim().toUpperCase();
  const holder = (input.bankAccountHolder || '').trim();
  const bankName = (input.bankName || '').trim();
  const rawAcc = (input.accountNumber || '').replace(/[\s-]+/g, '').toUpperCase();
  const rawConfirm =
    input.confirmAccountNumber !== undefined
      ? input.confirmAccountNumber.replace(/[\s-]+/g, '').toUpperCase()
      : undefined;
  const rawCode = (input.ifscCode || '').replace(/\s+/g, '').toUpperCase();
  const cleanCodeNoDash = rawCode.replace(/-/g, '');
  const upi = (input.upiId || '').trim();

  if (holder.length < 2 || holder.length > 100 || !/[A-Za-z]/.test(holder)) {
    return { valid: false, error: 'Enter the full account holder name as shown on the bank account.' };
  }
  if (bankName.length < 2 || bankName.length > 100) {
    return { valid: false, error: 'Enter a valid bank name.' };
  }
  if (rawConfirm !== undefined && rawAcc !== rawConfirm) {
    return { valid: false, error: 'Account number and Confirm Account Number do not match.' };
  }

  if (country === 'IN') {
    if (!/^\d{9,18}$/.test(rawAcc)) {
      return { valid: false, error: 'India bank account number must be 9 to 18 numeric digits.' };
    }
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(cleanCodeNoDash)) {
      return {
        valid: false,
        error: 'Invalid Indian IFSC code. Format must be 11 characters: 4 letters + 0 + 6 alphanumeric (e.g. SBIN0001234).',
      };
    }
    if (upi && !/^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$/.test(upi)) {
      return { valid: false, error: 'Invalid UPI ID format (example: name@okaxis).' };
    }
    return {
      valid: true,
      sanitized: {
        country,
        bankAccountHolder: holder,
        bankName,
        accountNumber: rawAcc,
        ifscCode: cleanCodeNoDash,
        upiId: upi || undefined,
      },
    };
  }

  if (country === 'BD') {
    if (!/^\d{10,17}$/.test(rawAcc)) {
      return { valid: false, error: 'Bangladesh bank account number must be 10 to 17 numeric digits.' };
    }
    if (!/^\d{9}$/.test(cleanCodeNoDash) && !isValidSwiftBic(cleanCodeNoDash)) {
      return {
        valid: false,
        error: 'Enter a valid 9-digit Bangladesh routing number or 8/11-character SWIFT code.',
      };
    }
    return {
      valid: true,
      sanitized: {
        country,
        bankAccountHolder: holder,
        bankName,
        accountNumber: rawAcc,
        ifscCode: cleanCodeNoDash,
      },
    };
  }

  if (country === 'US') {
    if (!/^\d{4,17}$/.test(rawAcc)) {
      return { valid: false, error: 'US bank account number must be 4 to 17 numeric digits.' };
    }
    if (!isValidUsRouting(cleanCodeNoDash)) {
      return { valid: false, error: 'Invalid 9-digit US ABA routing number.' };
    }
    return {
      valid: true,
      sanitized: {
        country,
        bankAccountHolder: holder,
        bankName,
        accountNumber: rawAcc,
        ifscCode: cleanCodeNoDash,
      },
    };
  }

  if (country === 'GB') {
    if (!/^\d{8}$/.test(rawAcc)) {
      return { valid: false, error: 'UK bank account number must be exactly 8 numeric digits.' };
    }
    if (!/^\d{6}$/.test(cleanCodeNoDash)) {
      return { valid: false, error: 'UK sort code must be exactly 6 numeric digits (e.g. 12-34-56).' };
    }
    return {
      valid: true,
      sanitized: {
        country,
        bankAccountHolder: holder,
        bankName,
        accountNumber: rawAcc,
        ifscCode: `${cleanCodeNoDash.slice(0, 2)}-${cleanCodeNoDash.slice(2, 4)}-${cleanCodeNoDash.slice(4, 6)}`,
      },
    };
  }

  if (country === 'AU') {
    if (!/^\d{6,10}$/.test(rawAcc)) {
      return { valid: false, error: 'Australian bank account number must be 6 to 10 numeric digits.' };
    }
    if (!/^\d{6}$/.test(cleanCodeNoDash)) {
      return { valid: false, error: 'Australian BSB number must be exactly 6 numeric digits.' };
    }
    return {
      valid: true,
      sanitized: {
        country,
        bankAccountHolder: holder,
        bankName,
        accountNumber: rawAcc,
        ifscCode: `${cleanCodeNoDash.slice(0, 3)}-${cleanCodeNoDash.slice(3, 6)}`,
      },
    };
  }

  if (country === 'CA') {
    if (!/^\d{7,12}$/.test(rawAcc)) {
      return { valid: false, error: 'Canadian bank account number must be 7 to 12 numeric digits.' };
    }
    if (!/^\d{8,9}$/.test(cleanCodeNoDash)) {
      return { valid: false, error: 'Canadian transit + institution number must be 8 or 9 digits.' };
    }
    return {
      valid: true,
      sanitized: {
        country,
        bankAccountHolder: holder,
        bankName,
        accountNumber: rawAcc,
        ifscCode: cleanCodeNoDash,
      },
    };
  }

  if (IBAN_LENGTHS[country]) {
    const expectedLen = IBAN_LENGTHS[country];
    if (!rawAcc.startsWith(country) || rawAcc.length !== expectedLen || !/^[A-Z]{2}\d{2}[A-Z0-9]+$/.test(rawAcc)) {
      return {
        valid: false,
        error: `Invalid ${COUNTRY_NAMES[country] || country} IBAN. Must start with ${country} and contain exactly ${expectedLen} characters.`,
      };
    }
    if (!isValidSwiftBic(cleanCodeNoDash)) {
      return { valid: false, error: 'Invalid SWIFT/BIC code (must be 8 or 11 characters, e.g. EBILAEADXXX).' };
    }
    return {
      valid: true,
      sanitized: {
        country,
        bankAccountHolder: holder,
        bankName,
        accountNumber: rawAcc,
        ifscCode: cleanCodeNoDash,
      },
    };
  }

  if (!/^[A-Z0-9]{6,34}$/.test(rawAcc) || !/\d{4,}/.test(rawAcc)) {
    return { valid: false, error: 'Enter a valid bank account number or IBAN (6–34 alphanumeric characters).' };
  }
  if (!isValidSwiftBic(cleanCodeNoDash)) {
    return { valid: false, error: 'Enter a valid 8 or 11 character SWIFT/BIC code.' };
  }

  return {
    valid: true,
    sanitized: {
      country,
      bankAccountHolder: holder,
      bankName,
      accountNumber: rawAcc,
      ifscCode: cleanCodeNoDash,
    },
  };
}
