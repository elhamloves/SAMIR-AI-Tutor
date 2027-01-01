// Demo content for the judges' demo mode (competition judging only).
//
// Everything a judge sees comes from this file: a sample book, sample study results, a sample plan
// and a sample reminder. Nothing here reads a real account, a real book or a real report, and no
// model is called, so the demo cannot be empty and cannot hit a daily limit.
//
// The bot uses the same content. `src/judgeDemo/sync-to-bot.sh` copies this file to
// `supabase/functions/telegram-report/judge-demo/seed.ts`; edit this file, then run the script.

const ar = {
  code: 'ar',
  dir: 'rtl',
  book: {
    title: 'العلوم — الصف الثالث الإعدادي',
    subject: 'العلوم',
    kind: 'كتاب تجريبي',
    pagesCount: 10,
    pages: [
      {
        n: 1,
        title: 'الخلية',
        keys: ['خلية', 'خلايا', 'نواة', 'غشاء', 'سيتوبلازم', 'جدار خلوي'],
        text: 'الخلية هي وحدة البناء والوظيفة في الكائن الحي. يحيط بالخلية غشاء بلازمي، وتحتوي على نواة تحمل المادة الوراثية، وسيتوبلازم تحدث فيه معظم التفاعلات. تتميز الخلية النباتية بجدار خلوي وبلاستيدات خضراء وفجوة عصارية كبيرة، ولا توجد هذه التراكيب في الخلية الحيوانية.',
        answer: 'الخلية هي وحدة البناء والوظيفة في الكائن الحي: غشاء بلازمي ونواة وسيتوبلازم. وتزيد الخلية النباتية بجدار خلوي وبلاستيدات خضراء وفجوة عصارية كبيرة.'
      },
      {
        n: 2,
        title: 'البناء الضوئي',
        keys: ['ضوء', 'شمس', 'كلوروفيل', 'بلاستيدات', 'بناء ضوئي', 'غذاء النبات'],
        text: 'البناء الضوئي عملية تصنع بها النباتات غذاءها. تحدث في البلاستيدات الخضراء لاحتوائها على الكلوروفيل. تمتص النبتة ضوء الشمس وثاني أكسيد الكربون والماء، وتنتج الجلوكوز والأكسجين. المعادلة: ثاني أكسيد الكربون + ماء + طاقة ضوئية ← جلوكوز + أكسجين.',
        answer: 'البناء الضوئي يصنع الغذاء في البلاستيدات الخضراء: ضوء الشمس + ثاني أكسيد الكربون + ماء ← جلوكوز + أكسجين.'
      },
      {
        n: 3,
        title: 'التنفس الخلوي',
        keys: ['طاقة', 'ميتوكوندريا', 'تنفس خلوي', 'جلوكوز'],
        text: 'التنفس الخلوي عملية تحرر الطاقة المخزنة في الجلوكوز داخل الميتوكوندريا. تحتاج إلى الأكسجين، وتنتج طاقة وثاني أكسيد الكربون وماء. البناء الضوئي يخزن الطاقة في الغذاء، والتنفس الخلوي يحرر هذه الطاقة ليستخدمها الجسم.',
        answer: 'التنفس الخلوي يحرر الطاقة من الجلوكوز داخل الميتوكوندريا، ويحتاج الأكسجين وينتج طاقة وثاني أكسيد الكربون وماء.'
      },
      {
        n: 4,
        title: 'الجهاز الهضمي',
        keys: ['هضم', 'معدة', 'امعاء', 'لعاب', 'فم', 'امتصاص', 'غذاء'],
        text: 'يبدأ الهضم في الفم بالمضغ وخلط الطعام باللعاب، ثم ينتقل الطعام عبر المريء إلى المعدة حيث يهضمه الحمض والإنزيمات، ثم إلى الأمعاء الدقيقة حيث يمتص الجسم الغذاء إلى الدم. أما الأمعاء الغليظة فتمتص الماء وتكوّن الفضلات.',
        answer: 'الهضم يبدأ في الفم، ثم المريء فالمعدة، ويمتص الغذاء في الأمعاء الدقيقة، وتمتص الأمعاء الغليظة الماء وتكوّن الفضلات.'
      },
      {
        n: 5,
        title: 'الجهاز التنفسي',
        keys: ['تنفس', 'يتنفس', 'رئة', 'رئتين', 'هواء', 'حويصلات', 'شهيق'],
        text: 'يدخل الهواء من الأنف إلى القصبة الهوائية، ثم إلى الشعبتين، ثم إلى الحويصلات الهوائية. في الحويصلات ينتقل الأكسجين إلى الدم ويخرج ثاني أكسيد الكربون. ويساعد الحجاب الحاجز على دخول الهواء وخروجه.',
        answer: 'الهواء يمشي: أنف ← قصبة هوائية ← شعبتان ← حويصلات هوائية. وفي الحويصلات ينتقل الأكسجين إلى الدم ويخرج ثاني أكسيد الكربون.'
      },
      {
        n: 6,
        title: 'الجهاز الدوري',
        keys: ['قلب', 'دم', 'شرايين', 'اوردة', 'دورة دموية'],
        text: 'يتكون الجهاز الدوري من القلب والأوعية الدموية والدم. يضخ القلب الدم في الشرايين إلى الجسم، ويعود في الأوردة. يحمل الدم الأكسجين والغذاء إلى الخلايا، وينقل الفضلات منها إلى أعضاء الإخراج.',
        answer: 'الجهاز الدوري = القلب + الأوعية الدموية + الدم. يحمل الدم الأكسجين والغذاء إلى الخلايا وينقل الفضلات منها.'
      },
      {
        n: 7,
        title: 'السلاسل الغذائية',
        keys: ['سلسلة', 'منتج', 'مستهلك', 'محللات', 'سلسلة غذائية'],
        text: 'تبدأ السلسلة الغذائية بالمنتج مثل النبات، ثم المستهلك الأول مثل الجرادة، ثم المستهلك الثاني مثل الضفدع. وتحلل البكتيريا والفطريات بقايا الكائنات. تنتقل الطاقة من كائن إلى آخر وتقل في كل خطوة.',
        answer: 'السلسلة الغذائية: منتج ← مستهلك أول ← مستهلك ثان، ثم محللات. والطاقة تقل في كل خطوة.'
      },
      {
        n: 8,
        title: 'دورة الماء',
        keys: ['ماء', 'مطر', 'تبخر', 'تكاثف', 'سحاب', 'بحار'],
        text: 'تتبخر مياه البحار بحرارة الشمس، ثم يتكاثف البخار مكوّنًا السحب، ثم يتساقط المطر أو الثلج، ثم تتجمع المياه في الأنهار والبحار. وتتكرر هذه المراحل في دورة الماء.',
        answer: 'دورة الماء: تبخر ← تكاثف ← تساقط ← تجمع. وتتكرر هذه المراحل باستمرار.'
      },
      {
        n: 9,
        title: 'حالات المادة',
        keys: ['مادة', 'صلب', 'سائل', 'غاز', 'انصهار', 'تجمد'],
        text: 'للمادة ثلاث حالات: صلبة وسائلة وغازية. عند التسخين ينصهر الصلب إلى سائل، ويتبخر السائل إلى غاز. وعند التبريد يتكاثف الغاز إلى سائل، ويتجمد السائل إلى صلب.',
        answer: 'للمادة ثلاث حالات: صلبة وسائلة وغازية. التسخين ينصهر ويبخر، والتبريد يكثف ويجمد.'
      },
      {
        n: 10,
        title: 'القوى والحركة',
        keys: ['قوة', 'احتكاك', 'نيوتن', 'حركة', 'سرعة', 'توازن'],
        text: 'القوة مؤثر يغير حالة الحركة أو شكل الجسم، وتقاس بالنيوتن. الاحتكاك قوة تعوق الحركة بين سطحين متلامسين. ويبقى الجسم ساكنًا أو يتحرك بسرعة ثابتة إذا كانت القوى المؤثرة عليه متوازنة.',
        answer: 'القوة تقاس بالنيوتن وتغير الحركة أو الشكل، والاحتكاك يعوق الحركة، والجسم يبقى على حاله إذا توازنت القوى.'
      }
    ]
  },
  stats: {
    minutesToday: 45,
    questionsToday: 12,
    pagesToday: 8,
    streakDays: 3,
    coins: 40,
    coinsToday: 8,
    goalMinutes: 60,
    examInDays: 6,
    openMistakes: [
      { question: 'ما الفرق بين البناء الضوئي والتنفس الخلوي؟', page: 3 },
      { question: 'أين يمتص الجسم الغذاء؟', page: 4 }
    ]
  },
  plan: [
    {
      day: 'today',
      items: [
        { title: 'قراءة صفحتَي البناء الضوئي والتنفس الخلوي (٢–٣)', minutes: 20 },
        { title: 'حل ٥ أسئلة على البناء الضوئي', minutes: 15 },
        { title: 'مراجعة الأخطاء المفتوحة', minutes: 10 }
      ]
    },
    {
      day: 'tomorrow',
      items: [
        { title: 'التنفس الخلوي: صفحة ٤', minutes: 20 },
        { title: 'تلخيص الدرس في خمس نقاط', minutes: 10 },
        { title: 'اختبار قصير من الكتاب', minutes: 15 }
      ]
    },
    {
      day: 'after',
      items: [
        { title: 'مراجعة شاملة للفصل الأول', minutes: 25 },
        { title: 'حل امتحان سابق', minutes: 20 }
      ]
    }
  ],
  reminder: {
    when: 'اليوم ٦:٠٠ مساءً',
    text: 'حصتك القادمة اليوم ٦:٠٠ مساءً: صفحتا البناء الضوئي والتنفس الخلوي، ثم ٥ أسئلة قصيرة.'
  },
  suggestions: ['ما هو البناء الضوئي؟', 'كيف يصل الغذاء إلى الدم؟', 'ما مراحل دورة الماء؟'],
  covers: ['الخلية', 'البناء الضوئي', 'التنفس الخلوي', 'الجهاز الهضمي', 'دورة الماء']
};

const en = {
  code: 'en',
  dir: 'ltr',
  book: {
    title: 'Science — Grade 8',
    subject: 'Science',
    kind: 'Demo book',
    pagesCount: 10,
    pages: [
      {
        n: 1,
        title: 'The cell',
        keys: ['cell', 'cells', 'nucleus', 'membrane', 'cytoplasm', 'cell wall'],
        text: 'The cell is the building block of every living thing. A cell has a membrane around it, a nucleus that holds the genetic material, and cytoplasm where most reactions happen. A plant cell also has a cell wall, chloroplasts and a large vacuole, which an animal cell does not have.',
        answer: 'The cell is the building block of life: membrane, nucleus and cytoplasm. A plant cell adds a cell wall, chloroplasts and a large vacuole.'
      },
      {
        n: 2,
        title: 'Photosynthesis',
        keys: ['sunlight', 'sun', 'chlorophyll', 'chloroplast', 'chloroplasts', 'photosynthesis'],
        text: 'Photosynthesis is how a plant makes its food. It happens in the chloroplasts, which contain chlorophyll. The plant takes sunlight, carbon dioxide and water, and makes glucose and oxygen. The equation: carbon dioxide + water + light energy → glucose + oxygen.',
        answer: 'Photosynthesis makes food in the chloroplasts: sunlight + carbon dioxide + water → glucose + oxygen.'
      },
      {
        n: 3,
        title: 'Cellular respiration',
        keys: ['energy', 'mitochondria', 'mitochondrion', 'glucose', 'respiration'],
        text: 'Cellular respiration releases the energy stored in glucose inside the mitochondria. It needs oxygen and produces energy, carbon dioxide and water. Photosynthesis stores energy in food; cellular respiration releases it for the body to use.',
        answer: 'Cellular respiration releases energy from glucose in the mitochondria. It needs oxygen and gives energy, carbon dioxide and water.'
      },
      {
        n: 4,
        title: 'The digestive system',
        keys: ['digestion', 'stomach', 'intestine', 'intestines', 'saliva', 'absorption', 'nutrients'],
        text: 'Digestion starts in the mouth, where teeth chew and saliva mixes with the food. Food then travels down the oesophagus to the stomach, where acid and enzymes break it down, and on to the small intestine, where nutrients pass into the blood. The large intestine absorbs water and forms waste.',
        answer: 'Digestion: mouth, then oesophagus, then stomach, then the small intestine, where nutrients enter the blood. The large intestine absorbs water.'
      },
      {
        n: 5,
        title: 'The respiratory system',
        keys: ['breathing', 'breathe', 'breath', 'lungs', 'lung', 'air', 'alveoli', 'inhale'],
        text: 'Air enters through the nose, goes down the trachea, into the two bronchi, and reaches the alveoli. In the alveoli oxygen passes into the blood and carbon dioxide leaves it. The diaphragm moves to draw air in and push it out.',
        answer: 'Air path: nose → trachea → bronchi → alveoli. In the alveoli oxygen enters the blood and carbon dioxide leaves it.'
      },
      {
        n: 6,
        title: 'The circulatory system',
        keys: ['heart', 'blood', 'arteries', 'veins', 'circulation'],
        text: 'The circulatory system is the heart, the blood vessels and the blood. The heart pumps blood through arteries to the body and it returns through veins. Blood carries oxygen and nutrients to the cells and carries waste away from them.',
        answer: 'The circulatory system is the heart, blood vessels and blood. Blood carries oxygen and nutrients to cells and waste away from them.'
      },
      {
        n: 7,
        title: 'Food chains',
        keys: ['chain', 'producer', 'consumer', 'decomposers', 'food chain'],
        text: 'A food chain starts with a producer such as a plant, then a first consumer such as a grasshopper, then a second consumer such as a frog. Bacteria and fungi break down the remains. Energy passes from one living thing to the next and decreases at every step.',
        answer: 'A food chain runs producer → first consumer → second consumer, then decomposers. Energy decreases at every step.'
      },
      {
        n: 8,
        title: 'The water cycle',
        keys: ['water', 'rain', 'evaporation', 'condensation', 'clouds', 'sea'],
        text: 'Heat from the sun evaporates water from the seas. The vapour condenses into clouds, then falls as rain or snow, and the water collects in rivers and seas again. These stages repeat in the water cycle.',
        answer: 'The water cycle: evaporation, condensation, precipitation, collection. The stages repeat.'
      },
      {
        n: 9,
        title: 'States of matter',
        keys: ['matter', 'solid', 'liquid', 'gas', 'melting', 'freezing'],
        text: 'Matter has three states: solid, liquid and gas. Heating melts a solid into a liquid and evaporates a liquid into a gas. Cooling condenses a gas into a liquid and freezes a liquid into a solid.',
        answer: 'Three states: solid, liquid, gas. Heating melts and evaporates; cooling condenses and freezes.'
      },
      {
        n: 10,
        title: 'Forces and motion',
        keys: ['force', 'friction', 'newton', 'motion', 'speed', 'balanced'],
        text: 'A force changes the motion of an object or its shape, and is measured in newtons. Friction is a force that opposes motion between two surfaces in contact. An object stays still, or keeps a steady speed, when the forces on it are balanced.',
        answer: 'A force is measured in newtons and changes motion or shape. Friction opposes motion, and balanced forces leave an object as it is.'
      }
    ]
  },
  stats: {
    minutesToday: 45,
    questionsToday: 12,
    pagesToday: 8,
    streakDays: 3,
    coins: 40,
    coinsToday: 8,
    goalMinutes: 60,
    examInDays: 6,
    openMistakes: [
      { question: 'What is the difference between photosynthesis and cellular respiration?', page: 3 },
      { question: 'Where does the body absorb nutrients?', page: 4 }
    ]
  },
  plan: [
    {
      day: 'today',
      items: [
        { title: 'Read pages 2–3 on photosynthesis and cellular respiration', minutes: 20 },
        { title: 'Answer 5 questions on photosynthesis', minutes: 15 },
        { title: 'Review the open mistakes', minutes: 10 }
      ]
    },
    {
      day: 'tomorrow',
      items: [
        { title: 'Cellular respiration: page 4', minutes: 20 },
        { title: 'Summarise the lesson in five points', minutes: 10 },
        { title: 'Short quiz from the book', minutes: 15 }
      ]
    },
    {
      day: 'after',
      items: [
        { title: 'Review the whole first chapter', minutes: 25 },
        { title: 'Work through a past exam', minutes: 20 }
      ]
    }
  ],
  reminder: {
    when: 'today at 6:00 pm',
    text: 'Your next session is today at 6:00 pm: the photosynthesis and cellular respiration pages, then 5 short questions.'
  },
  suggestions: ['What is photosynthesis?', 'How do nutrients reach the blood?', 'What are the stages of the water cycle?'],
  covers: ['The cell', 'Photosynthesis', 'Cellular respiration', 'The digestive system', 'The water cycle']
};

export default { ar, en };
