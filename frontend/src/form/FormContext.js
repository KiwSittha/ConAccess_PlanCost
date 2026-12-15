import { createContext, useContext } from 'react';

// ค่าในฟอร์มและคำสั่งแก้ค่า — App เป็นเจ้าของ state ช่องต่าง ๆ อ่าน/เขียนผ่าน context นี้
export const FormContext = createContext(null);
export const useForm = () => useContext(FormContext);
