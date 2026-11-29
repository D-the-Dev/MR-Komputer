import React from 'react';
import { Search, X } from 'lucide-react';
import './SearchBar.css';

const SearchBar = ({ 
  value, 
  onChange, 
  placeholder = 'Cari komponen PC seperti Ryzen 5, RTX 4060, atau B650...',
  onClear 
}) => {
  return (
    <div className="search-bar-container">
      <Search className="search-icon" size={18} />
      <input
        type="text"
        className="search-input"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
      />
      {value && (
        <button 
          className="search-clear-btn" 
          onClick={onClear || (() => onChange(''))}
          type="button"
          aria-label="Bersihkan pencarian"
        >
          <X size={16} />
        </button>
      )}
    </div>
  );
};

export default SearchBar;
