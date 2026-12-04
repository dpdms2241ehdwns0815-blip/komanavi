'use client';

export interface SyllabusFactCardProps {
  evalBreakdown?: string;
  examInfo?: string;
  attendancePolicy?: string;
  tags?: string[];
  academicYear?: string;
  reviewCount?: number;
  onStartReview?: () => void;
}

// Removed per non-profit & clean UX policy (no Syllabus Fact Card / no Pro 30-day free trial prompts)
export function SyllabusFactCard(_props: SyllabusFactCardProps) {
  return null;
}
