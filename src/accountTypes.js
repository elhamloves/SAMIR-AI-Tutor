// Account types: chosen at sign-up, stored in samir_profiles.account_type.
export const TYPES = {
  student: { en: 'Student', ar: 'طالب', icon: '🎒', descEn: 'Study with Samir: upload files, ask questions, quizzes.', descAr: 'ادرس مع سمير: ارفع ملفات، واسأل، وحل اختبارات.', es: 'Estudiante', descEs: 'Estudia con Samir: sube archivos, haz preguntas y cuestionarios.' },
  learning: { en: 'Student with learning difficulties', ar: 'طالب لديه صعوبات تعلم', icon: '🌟', descEn: 'Same as Student, with support made for learning difficulties.', descAr: 'مثل الطالب، مع دعم مخصص لصعوبات التعلم.', es: 'Estudiante con dificultades de aprendizaje', descEs: 'Igual que Estudiante, con apoyo pensado para dificultades de aprendizaje.' },
  teacher: { en: 'Teacher', ar: 'معلم', icon: '👩‍🏫', descEn: 'Tools for teachers, including the exam-marking assistant.', descAr: 'أدوات للمعلمين، منها مساعد تصحيح الامتحانات.', es: 'Docente', descEs: 'Herramientas para docentes, incluido el asistente de corrección de exámenes.' },
  center: { en: 'Center / School', ar: 'مركز / مدرسة', icon: '🏫', descEn: 'For tutoring centers and schools, including exam marking.', descAr: 'للمراكز التعليمية والمدارس، منها تصحيح الامتحانات.', es: 'Centro / Escuela', descEs: 'Para centros de refuerzo y escuelas, incluida la corrección de exámenes.' },
};
export const TYPE_KEYS = ['student', 'learning', 'teacher', 'center'];
export const isTeacherSide = (t) => t === 'teacher' || t === 'center';

// Pages shown in the menu for each type. Teachers and centers get the exam-marking page, not the student-only pages.
const STUDENT_PAGES = ['home', 'study', 'tutor', 'detective', 'quiz', 'tracker', 'chats', 'schedule', 'groups', 'community', 'about'];
const TEACHER_PAGES = ['home', 'exam', 'tutor', 'quiz', 'chats', 'schedule', 'groups', 'community', 'about'];
export const pagesFor = (t) => (isTeacherSide(t) ? TEACHER_PAGES : STUDENT_PAGES);
export const bottomTabsFor = (t) => (isTeacherSide(t) ? ['home', 'tutor', 'exam', 'quiz'] : ['home', 'tutor', 'study', 'quiz']);
