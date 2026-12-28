import { createContext, useContext, useState } from 'react';

const BookingContext = createContext(null);

export function BookingProvider({ children }) {
  const [currentDoctor, initiateBooking] = useState(null);
  return (
    <BookingContext.Provider value={{ currentDoctor, initiateBooking }}>
      {children}
    </BookingContext.Provider>
  );
}

export function useBooking() {
  return useContext(BookingContext);
}
