import React from 'react';

const MrKomputerLogo = ({ size = 28, className = '' }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 64 64"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    <rect x="10" y="6" width="44" height="30" rx="6" fill="#312E81" stroke="#818CF8" strokeWidth="3" />
    <rect x="14" y="10" width="36" height="22" rx="3" fill="#0F172A" />
    {/* Glasses / Eyes */}
    <rect x="18.5" y="15" width="9.5" height="6.5" rx="1.5" fill="#38BDF8" />
    <rect x="36" y="15" width="9.5" height="6.5" rx="1.5" fill="#38BDF8" />
    <line x1="28" y1="18" x2="36" y2="18" stroke="#38BDF8" strokeWidth="2.2" />
    {/* Smile */}
    <path d="M27 25.5 Q32 29 37 25.5" stroke="#34D399" strokeWidth="2.4" strokeLinecap="round" fill="none" />
    {/* Stand */}
    <rect x="28" y="36" width="8" height="4" fill="#64748B" />
    {/* Suit Body */}
    <path d="M10 58 C10 44 20 40 32 40 C44 40 54 44 54 58 Z" fill="#1E293B" stroke="#818CF8" strokeWidth="2.5" />
    {/* White Shirt */}
    <polygon points="24,40 40,40 32,54" fill="#F8FAFC" />
    {/* Lapels */}
    <polygon points="24,40 19,42 28.5,53" fill="#334155" />
    <polygon points="40,40 45,42 35.5,53" fill="#334155" />
    {/* Tie */}
    <polygon points="30.2,41 33.8,41 34.8,52 32,56.5 29.2,52" fill="#EF4444" />
    {/* Pocket Square */}
    <polygon points="41,50 46,50 44.5,46.5" fill="#10B981" />
  </svg>
);

export default MrKomputerLogo;
