'use client';

import RequireRole from '@/components/auth/RequireRole';
import CoachPlan from '@/components/christmas/CoachPlan';

/** /christmas/coach — the plan, the cards to print and the answers. For coaches and admins. */
export default function ChristmasCoachPage() {
  return (
    <RequireRole allow={['coach', 'admin']}>
      <CoachPlan />
    </RequireRole>
  );
}
