import React from 'react';

interface BullseyeIconProps {
  className?: string;
}

/**
 * Classic red-and-white bullseye used for the "Hole in One" achievement.
 * Fills are fixed (not currentColor) so it always reads as red/white.
 */
const BullseyeIcon: React.FC<BullseyeIconProps> = ({ className = "h-6 w-6" }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 24 24"
    className={className}
    role="img"
    aria-hidden="true"
  >
    <circle cx="12" cy="12" r="11" fill="#DC2626" />
    <circle cx="12" cy="12" r="8.25" fill="#FFFFFF" />
    <circle cx="12" cy="12" r="5.5" fill="#DC2626" />
    <circle cx="12" cy="12" r="2.75" fill="#FFFFFF" />
  </svg>
);

export default BullseyeIcon;
