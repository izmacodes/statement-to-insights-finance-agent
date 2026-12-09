import React from 'react';
import type { StatusMeta } from '../status';

interface StatusIconProps {
  name: StatusMeta['iconName'];
  size?: number;
}

export function StatusIcon({ name, size = 15 }: StatusIconProps) {
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 20 20',
    fill: 'none',
    'aria-hidden': true as const,
  };

  switch (name) {
    case 'check':
      return (
        <svg {...common}>
          <circle cx="10" cy="10" r="8" stroke="currentColor" strokeWidth="1.8" />
          <path
            d="M6.5 10.2l2.3 2.3 4.8-5"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'warning':
      return (
        <svg {...common}>
          <path
            d="M10 3L18 17H2L10 3Z"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <path d="M10 8v4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          <circle cx="10" cy="14.2" r="1" fill="currentColor" />
        </svg>
      );
    case 'breach':
      return (
        <svg {...common}>
          <circle cx="10" cy="10" r="8" stroke="currentColor" strokeWidth="1.8" />
          <path
            d="M7 7l6 6M13 7l-6 6"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'clock':
      return (
        <svg {...common}>
          <circle cx="10" cy="10" r="8" stroke="currentColor" strokeWidth="1.8" />
          <path
            d="M10 5.5V10l3 2"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'conflict':
      return (
        <svg {...common}>
          <path
            d="M10 2.5L17.5 10 10 17.5 2.5 10 10 2.5Z"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <path d="M10 6.8v3.6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          <circle cx="10" cy="13.2" r="1" fill="currentColor" />
        </svg>
      );
    case 'circle':
    default:
      return (
        <svg {...common}>
          <circle
            cx="10"
            cy="10"
            r="7.5"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeDasharray="3 2.5"
          />
        </svg>
      );
  }
}
