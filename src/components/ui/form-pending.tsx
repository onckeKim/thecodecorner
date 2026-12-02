"use client";

import { createContext } from "react";

/** Pending state for forms submitted with onSubmit + a transition (useFormStatus only sees `action` forms). */
export const FormPendingContext = createContext(false);
