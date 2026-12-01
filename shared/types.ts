export type UserRole = 'dumper_owner' | 'contractor' | 'admin' | 'company_manager';

export type VerificationStatus =
  | 'not_submitted'
  | 'pending_verification'
  | 'approved'
  | 'rejected'
  | 'additional_info_required';

export type AccountStatus = 'active' | 'suspended';

export type VehicleStatus =
  | 'available'
  | 'booked'
  | 'currently_rented'
  | 'under_maintenance'
  | 'temporarily_unavailable'
  | 'suspended';

export type PricingModel = 'daily' | 'monthly' | 'hourly' | 'per_trip' | 'per_km';

export type BookingStatus =
  | 'draft'
  | 'requested'
  | 'under_negotiation'
  | 'accepted'
  | 'rejected'
  | 'agreement_pending'
  | 'confirmed'
  | 'active'
  | 'completed'
  | 'cancelled'
  | 'disputed';

export type InvoiceStatus =
  | 'pending'
  | 'due'
  | 'partially_paid'
  | 'paid'
  | 'overdue'
  | 'disputed';

export type PaymentStatus =
  | 'submitted'
  | 'processing'
  | 'verified'
  | 'paid'
  | 'failed'
  | 'rejected'
  | 'disputed'
  | 'refunded';

export type PaymentMethod = 'direct_upi' | 'gateway_razorpay';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: UserRole;
  businessName: string;
  address: string;
  verificationStatus: VerificationStatus;
  verificationNotes: string | null;
  status: AccountStatus;
  emailVerified: boolean;
  phoneVerified: boolean;
  companyId: string | null;
  isRestricted?: boolean;
  restrictionReason?: string | null;
  profileCompletion: number;
  createdAt: string;
}

export interface VehicleDTO {
  id: string;
  ownerId: string;
  ownerName: string;
  ownerBusinessName: string;
  ownerVerified: boolean;
  ownerUpiId: string | null;
  ownerUpiDisplayName: string | null;
  ownerIsDemoUpi: boolean;
  companyId: string | null;
  registrationNumber: string;
  brand: string;
  model: string;
  manufacturingYear: number;
  dumperType: string;
  capacityTonnes: number;
  capacityCubicMeters: number;
  fuelType: string;
  locationCity: string;
  locationState: string;
  dailyRatePaise: number;
  monthlyRatePaise: number;
  hourlyRatePaise: number;
  tripRatePaise: number;
  perKmRatePaise: number;
  pricingType: PricingModel;
  status: VehicleStatus;
  listingVerified: boolean;
  imageUrl: string;
  description: string;
  gpsDeviceId: string | null;
  documents: VehicleDocumentDTO[];
  createdAt: string;
}

export interface VehicleDocumentDTO {
  id: string;
  vehicleId: string;
  docType: 'rc' | 'insurance' | 'fitness' | 'permit';
  docNumber: string;
  expiryDate: string;
  status: 'valid' | 'expiring_soon' | 'expired' | 'pending';
  fileName: string;
  updatedAt: string;
}

export interface ContractorReliabilityDTO {
  contractorId: string;
  contractorName: string;
  businessName: string;
  verificationStatus: VerificationStatus;
  totalCompletedRentals: number;
  totalVerifiedInvoices: number;
  onTimePayments: number;
  delayedPayments: number;
  outstandingBalancePaise: number;
  overdueBalancePaise: number;
  activeRestrictionsCount: number;
  isRestricted: boolean;
  restrictionReason: string | null;
  resolvedDisputesCount: number;
  openDisputesCount: number;
  reliabilityTier: 'Verified Strong' | 'Moderate / Watch' | 'Restricted — Overdue Dues' | 'New Account';
}

export interface RestrictionBannerInfo {
  isRestricted: boolean;
  reason: string | null;
  overdueInvoices: Array<{
    id: string;
    invoiceNumber: string;
    ownerName: string;
    ownerBusinessName: string;
    outstandingPaise: number;
    dueDate: string;
    graceEndDate: string;
    status: InvoiceStatus;
  }>;
  totalOverduePaise: number;
  stepsToResolve: string[];
}
