import { randomBytes, randomUUID } from 'node:crypto';
import { appendFile, mkdir, readFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { pino } from 'pino';
import { loadWorkerConfig } from '../config/env.ts';
import { createDatabase } from '../db/client.ts';
import {
  accounts,
  assessments,
  courses,
  fileObjects,
  learningResources,
  modules,
  topics,
  users,
} from '../db/schema/index.ts';
import { startJobQueue } from '../jobs/queue.ts';
import { loggerOptions } from '../lib/logger.ts';
import { createStorage } from '../lib/storage.ts';
import {
  addItem,
  copyPreQuestions,
  createAssessment,
  createObjective,
  publishAssessment,
  updateDraftSettings,
} from '../modules/assessments/service.ts';
import { recordAudit } from '../modules/audit/record.ts';
import {
  addModule,
  addTopic,
  changeCourseStatus,
  createCourse,
  type Actor,
} from '../modules/courses/service.ts';
import { completeUpload, presignParts, startUpload } from '../modules/courses/uploads.ts';
import { hashPassword } from '../modules/identity/password-hashing.ts';

/**
 * Development only: adds five published demo courses (six modules, three video lessons
 * each, with published course and module pre- and post-assessments) and one Learner with
 * no enrolments. Lesson videos are short title-card clips
 * recorded with Playwright's Chromium, then uploaded through the normal quarantine path,
 * so the running worker checks and scans every file before the course is published.
 * Courses whose code already exists, and the Learner if present, are left alone.
 * The Learner's generated password is appended to the git-ignored `.env.demo`, never printed.
 *
 *   npm run demo:seed -w @elearning/api   (with `npm run dev` running)
 */

type Topic = [title: string, description: string];
type Module = [title: string, description: string, topics: Topic[]];
interface DemoCourse {
  code: string;
  title: string;
  summary: string;
  description: string;
  modules: Module[];
}

const COURSES: DemoCourse[] = [
  {
    code: 'AI-201',
    title: 'Generative AI at Work',
    summary: 'Use AI assistants well: write clear prompts, check the output and keep data safe.',
    description:
      'A practical introduction to generative AI for everyday work. You will learn how large language models produce text, how to write prompts that get useful answers, how to check what comes back, and how to use these tools responsibly with company data.',
    modules: [
      [
        'How generative AI works',
        'What large language models are, and what they are not.',
        [
          ['From autocomplete to assistants', 'How predicting the next word became a useful tool.'],
          ['Tokens, context and memory', 'Why long conversations drift and how to manage it.'],
          ['Where models go wrong', 'Hallucinations, stale knowledge and overconfidence.'],
        ],
      ],
      [
        'Writing effective prompts',
        'Simple patterns that make answers more useful.',
        [
          ['Role, task and format', 'A three-part structure for clear requests.'],
          ['Giving examples', 'Show the model what good looks like.'],
          ['Iterating on a draft', 'Refine the answer instead of starting over.'],
        ],
      ],
      [
        'Everyday workflows',
        'Putting assistants to work on real tasks.',
        [
          ['Summarising long documents', 'Get the key points without losing the nuance.'],
          ['Drafting emails and reports', 'Faster first drafts in your own voice.'],
          ['Brainstorming and planning', 'Use AI as a thinking partner.'],
        ],
      ],
      [
        'Checking AI output',
        'Trust, but verify.',
        [
          ['Fact-checking claims', 'Trace statements back to reliable sources.'],
          ['Spotting bias', 'Recognise one-sided or unfair answers.'],
          ['Knowing when not to use AI', 'Tasks that need a human decision.'],
        ],
      ],
      [
        'Responsible and secure use',
        'Protect people and data while using AI tools.',
        [
          ['What not to paste into a chatbot', 'Personal, confidential and regulated data.'],
          ['Copyright and attribution', 'Who owns AI-assisted work.'],
          ['Your organisation’s AI policy', 'Approved tools and how to use them.'],
        ],
      ],
      [
        'AI agents and automation',
        'Where assistants are heading next.',
        [
          ['What an AI agent is', 'Models that plan and use tools.'],
          ['Automating repeatable tasks', 'Good candidates and poor ones.'],
          ['Keeping a human in the loop', 'Review points that keep automation safe.'],
        ],
      ],
    ],
  },
  {
    code: 'SEC-110',
    title: 'Cybersecurity Essentials',
    summary: 'Recognise common attacks and build habits that keep you and your organisation safe.',
    description:
      'Most security incidents start with a person, not a machine. This course covers the threats you are most likely to meet, from phishing to ransomware, and the everyday habits that stop them: strong sign-in, careful data handling and fast reporting.',
    modules: [
      [
        'The threat landscape',
        'Who attacks organisations, and why.',
        [
          ['Why attackers target people', 'Social engineering explained.'],
          ['Ransomware in plain terms', 'How it spreads and what it costs.'],
          ['Supply-chain attacks', 'When a trusted supplier becomes the way in.'],
        ],
      ],
      [
        'Phishing and social engineering',
        'Spot the message before you click.',
        [
          ['Anatomy of a phishing email', 'The signs that give it away.'],
          ['Phone and text scams', 'Vishing and smishing.'],
          ['Deepfakes and AI-written lures', 'New tricks, same defences.'],
        ],
      ],
      [
        'Passwords and sign-in',
        'Make accounts hard to take over.',
        [
          ['Long, unique passwords', 'Why length beats complexity.'],
          ['Password managers', 'Remember one password, not fifty.'],
          ['Two-step verification and passkeys', 'A second lock on every door.'],
        ],
      ],
      [
        'Protecting data',
        'Handle information according to its sensitivity.',
        [
          ['Classifying information', 'Public, internal, confidential.'],
          ['Sharing files safely', 'Links, permissions and expiry.'],
          ['Working securely from anywhere', 'Public Wi-Fi, screens and devices.'],
        ],
      ],
      [
        'Devices and software',
        'Keep the tools you use in good shape.',
        [
          ['Updates and patching', 'Why “remind me later” is risky.'],
          ['Safe downloads and extensions', 'Install only what you trust.'],
          ['Lost or stolen devices', 'What to do in the first hour.'],
        ],
      ],
      [
        'When something goes wrong',
        'Fast reporting limits the damage.',
        [
          ['Recognising an incident', 'Unusual signs worth reporting.'],
          ['How to report it', 'Who to tell and what to include.'],
          ['Learning from incidents', 'Blameless reviews make everyone safer.'],
        ],
      ],
    ],
  },
  {
    code: 'DATA-150',
    title: 'Data Analytics with Python',
    summary:
      'Clean, explore and visualise data with Python and pandas, from first steps to a report.',
    description:
      'Learn the workflow analysts use every day: load data, clean it, explore it and present what you find. The course uses Python with pandas and simple charts, and assumes no prior programming experience.',
    modules: [
      [
        'Getting started',
        'Set up your tools and learn the basics of Python.',
        [
          ['Notebooks and your first script', 'Run code a cell at a time.'],
          ['Variables, lists and dictionaries', 'The building blocks of every analysis.'],
          ['Loops and functions', 'Repeat work without repeating code.'],
        ],
      ],
      [
        'Working with pandas',
        'Tables of data made easy.',
        [
          ['Series and DataFrames', 'How pandas stores data.'],
          ['Reading CSV and Excel files', 'Bring your data in.'],
          ['Selecting and filtering rows', 'Find the records that matter.'],
        ],
      ],
      [
        'Cleaning data',
        'Real data is messy: fix it before you trust it.',
        [
          ['Missing values', 'Find, fill or drop them.'],
          ['Fixing types and formats', 'Dates, numbers and text.'],
          ['Removing duplicates', 'Count each record once.'],
        ],
      ],
      [
        'Exploring data',
        'Ask questions and let the data answer.',
        [
          ['Summary statistics', 'Averages, spread and outliers.'],
          ['Grouping and aggregating', 'Totals by category.'],
          ['Joining tables', 'Combine data from different sources.'],
        ],
      ],
      [
        'Visualising results',
        'Choose the right chart for the message.',
        [
          ['Bar and line charts', 'Compare categories and trends.'],
          ['Distributions', 'Histograms and box plots.'],
          ['Making charts readable', 'Labels, colour and accessibility.'],
        ],
      ],
      [
        'From analysis to insight',
        'Turn numbers into decisions.',
        [
          ['Telling a story with data', 'Lead with the finding.'],
          ['Building a simple report', 'Share results others can reuse.'],
          ['Capstone walkthrough', 'An end-to-end analysis, step by step.'],
        ],
      ],
    ],
  },
  {
    code: 'CLOUD-120',
    title: 'Cloud Computing Fundamentals',
    summary: 'Understand cloud services, costs and security well enough to make sound decisions.',
    description:
      'A vendor-neutral introduction to the cloud. You will learn the service models, the core building blocks of compute, storage and networking, how cloud costs work, and who is responsible for security when your systems run on someone else’s hardware.',
    modules: [
      [
        'What the cloud is',
        'Concepts and vocabulary.',
        [
          ['On-premises versus cloud', 'What changes and what does not.'],
          ['IaaS, PaaS and SaaS', 'The three service models.'],
          ['Regions and availability zones', 'Where your systems actually run.'],
        ],
      ],
      [
        'Compute',
        'Running applications in the cloud.',
        [
          ['Virtual machines', 'Servers on demand.'],
          ['Containers', 'Package once, run anywhere.'],
          ['Serverless functions', 'Pay only when code runs.'],
        ],
      ],
      [
        'Storage and databases',
        'Keep data safe and available.',
        [
          ['Object, block and file storage', 'Pick the right kind.'],
          ['Managed databases', 'Let the provider handle the upkeep.'],
          ['Backups and recovery', 'Plan for the bad day.'],
        ],
      ],
      [
        'Networking',
        'Connect services securely.',
        [
          ['Virtual networks', 'Your private space in the cloud.'],
          ['Load balancing', 'Spread traffic across servers.'],
          ['Content delivery', 'Serve users from nearby.'],
        ],
      ],
      [
        'Security and identity',
        'Who can do what, and how you know.',
        [
          ['The shared responsibility model', 'What the provider secures and what you do.'],
          ['Identity and access management', 'Least privilege in practice.'],
          ['Encryption basics', 'Data at rest and in transit.'],
        ],
      ],
      [
        'Cost and operations',
        'Run the cloud sensibly.',
        [
          ['How cloud pricing works', 'Pay-as-you-go, reserved and spot.'],
          ['Monitoring and alerts', 'Know before your users do.'],
          ['FinOps habits', 'Keep spending visible and under control.'],
        ],
      ],
    ],
  },
  {
    code: 'ESG-130',
    title: 'Sustainability and ESG Reporting',
    summary:
      'Learn how organisations measure, reduce and report their environmental and social impact.',
    description:
      'Environmental, social and governance (ESG) reporting is now expected by investors, customers and regulators. This course explains the main frameworks, how carbon emissions are measured, and how to collect data you can stand behind.',
    modules: [
      [
        'Why sustainability matters',
        'The business case and the bigger picture.',
        [
          ['Climate change in brief', 'The science behind the targets.'],
          ['What ESG means', 'Environmental, social and governance factors.'],
          ['Stakeholder expectations', 'Investors, customers and employees.'],
        ],
      ],
      [
        'Measuring carbon',
        'You can only reduce what you measure.',
        [
          ['Scopes 1, 2 and 3', 'Direct, energy and value-chain emissions.'],
          ['Emission factors', 'Turning activity data into tonnes of CO₂e.'],
          ['Building a carbon inventory', 'A step-by-step approach.'],
        ],
      ],
      [
        'Reporting frameworks',
        'The standards behind the reports.',
        [
          ['GRI and ISSB standards', 'Global baselines for disclosure.'],
          ['Regional rules', 'How reporting requirements differ by market.'],
          ['Materiality assessments', 'Report on what matters most.'],
        ],
      ],
      [
        'Reducing impact',
        'From targets to action.',
        [
          ['Setting science-based targets', 'Ambition that adds up.'],
          ['Energy and operations', 'Quick wins and long-term change.'],
          ['Working with suppliers', 'Tackling Scope 3 together.'],
        ],
      ],
      [
        'The social and governance pillars',
        'People and oversight.',
        [
          ['Diversity, equity and inclusion data', 'Measure fairly and respectfully.'],
          ['Human rights in supply chains', 'Due diligence basics.'],
          ['Board oversight and ethics', 'Who is accountable.'],
        ],
      ],
      [
        'Credible reporting',
        'Avoid greenwashing and earn trust.',
        [
          ['Data quality and controls', 'Numbers you can defend.'],
          ['Assurance and audit', 'Independent checks on your report.'],
          ['Communicating progress honestly', 'Clear claims, no greenwashing.'],
        ],
      ],
    ],
  },
];

/** A true/false question, or a single-choice question with the correct option first. */
type Question =
  [stem: string, answer: boolean] | [stem: string, correct: string, ...wrong: string[]];
/** One learning objective per module, and the questions that test it. */
type Quiz = [objective: string, ...questions: Question[]];

/**
 * Per course, one quiz per module in module order. Each module gets a pre- and a
 * post-assessment with the same questions; the course pre- and post-assessments use the
 * first question of every module.
 */
const QUIZZES: Record<string, Quiz[]> = {
  'AI-201': [
    [
      'Explain how large language models generate text and where they go wrong.',
      [
        'A large language model produces text by:',
        'Predicting the most likely next token, one step at a time',
        'Looking up answers in a fixed database',
        'Copying whole paragraphs from the web',
        'Running a search engine query',
      ],
      [
        'What is a “hallucination” in generative AI?',
        'A confident answer that is false or made up',
        'A picture generated from text',
        'A model refusing to answer',
        'A slow response',
      ],
      ['A model always knows about events after its training data was collected.', false],
    ],
    [
      'Write clear prompts that produce useful answers.',
      [
        'Which prompt is most likely to get a useful answer?',
        '“Act as an HR adviser. Summarise this policy in five bullet points for new starters.”',
        '“Policy?”',
        '“Tell me everything.”',
        '“Make it better.”',
      ],
      [
        'Including an example of the output you want is called:',
        'Few-shot prompting',
        'Fine-tuning',
        'Tokenising',
        'Temperature setting',
      ],
      ['Refining a draft over several turns usually beats starting a new chat each time.', true],
    ],
    [
      'Use AI assistants for everyday writing and planning tasks.',
      [
        'When asking an assistant to summarise a long report, you should:',
        'Say who the summary is for and how long it should be',
        'Paste only the title',
        'Ask for “a summary” with no other detail',
        'Skip checking the result',
      ],
      [
        'Which task is a good fit for an AI assistant?',
        'Drafting a first version of a routine email',
        'Approving a colleague’s pay rise',
        'Signing a contract on your behalf',
        'Deciding a disciplinary outcome',
      ],
      ['An AI-drafted email should be read and edited before you send it.', true],
    ],
    [
      'Check AI output for accuracy and bias.',
      [
        'The best way to check a factual claim from an AI assistant is to:',
        'Confirm it against a reliable original source',
        'Ask the same assistant if it is sure',
        'Assume it is right if it sounds confident',
        'Check how long the answer is',
      ],
      [
        'Which is a sign that an answer may be biased?',
        'It presents only one side of a debated issue',
        'It uses bullet points',
        'It is under 100 words',
        'It includes a date',
      ],
      ['Decisions that affect people’s jobs should be left entirely to AI.', false],
    ],
    [
      'Use AI tools in line with data protection and company policy.',
      [
        'Which of these should you never paste into a public chatbot?',
        'A customer’s personal details',
        'A public news article',
        'A recipe',
        'A question about grammar',
      ],
      [
        'If you are unsure whether an AI tool is approved for work, you should:',
        'Check your organisation’s AI policy or ask IT',
        'Use it anyway',
        'Use a personal account instead',
        'Ask the chatbot itself',
      ],
      ['Work you create with AI help can still raise copyright questions.', true],
    ],
    [
      'Describe AI agents and keep people in control of automation.',
      [
        'What makes an AI agent different from a simple chatbot?',
        'It can plan steps and use tools to complete a task',
        'It only answers yes or no',
        'It cannot use the internet',
        'It has no memory at all',
      ],
      [
        'Which task is the poorest candidate for full automation?',
        'Approving large payments',
        'Formatting a weekly report',
        'Renaming files consistently',
        'Sorting emails into folders',
      ],
      ['A human review step is a useful safeguard in automated workflows.', true],
    ],
  ],
  'SEC-110': [
    [
      'Describe the most common cyber threats to organisations.',
      [
        'Social engineering means:',
        'Tricking people into giving access or information',
        'Building secure networks',
        'Writing antivirus software',
        'Encrypting files',
      ],
      [
        'Ransomware typically:',
        'Encrypts files and demands payment to unlock them',
        'Speeds up your computer',
        'Deletes spam email',
        'Backs up your data',
      ],
      ['A trusted supplier’s software can be a way into your organisation.', true],
    ],
    [
      'Recognise phishing and other social engineering attempts.',
      [
        'Which is a common sign of a phishing email?',
        'Urgent pressure to click a link or pay now',
        'Your colleague’s usual signature',
        'A message you were expecting',
        'A link to the intranet that you typed yourself',
      ],
      [
        'A scam carried out by text message is called:',
        'Smishing',
        'Vishing',
        'Spoofing',
        'Patching',
      ],
      ['A voice that sounds exactly like your manager proves the call is genuine.', false],
    ],
    [
      'Protect accounts with strong passwords and two-step verification.',
      [
        'Which password is strongest?',
        'A long passphrase of four random words',
        'Password123!',
        'Your pet’s name and birth year',
        'Qwerty',
      ],
      [
        'A password manager helps by:',
        'Creating and remembering a unique password for each account',
        'Sharing passwords with your team by email',
        'Removing the need for any password',
        'Printing your passwords',
      ],
      ['Two-step verification helps even if your password is stolen.', true],
    ],
    [
      'Handle and share information according to its classification.',
      [
        'Which information should be classed as confidential?',
        'Employee salary details',
        'The company’s public address',
        'A published press release',
        'Opening hours shown on the website',
      ],
      [
        'The safest way to share a confidential file is:',
        'A link limited to named people that expires',
        'A public link anyone can open',
        'A personal email account',
        'A USB stick left on a desk',
      ],
      ['Public Wi-Fi is safe for confidential work without extra protection.', false],
    ],
    [
      'Keep devices and software up to date and secure.',
      [
        'Why do software updates matter for security?',
        'They fix weaknesses that attackers could use',
        'They change the desktop background',
        'They make passwords unnecessary',
        'They delete old files',
      ],
      [
        'If your work laptop is lost, you should first:',
        'Report it straight away',
        'Wait a week to see if it turns up',
        'Buy a replacement quietly',
        'Post about it on social media',
      ],
      ['Browser extensions from unknown publishers can put your data at risk.', true],
    ],
    [
      'Recognise and report security incidents promptly.',
      [
        'Which of these should you report as a possible incident?',
        'You entered your password on an odd-looking page after clicking a link',
        'Your screen brightness changed',
        'A colleague went on holiday',
        'You received a newsletter you subscribed to',
      ],
      [
        'When reporting an incident, it helps to include:',
        'What happened, when, and what you have done since',
        'Only your name',
        'Nothing until you are certain',
        'A guess about who did it',
      ],
      ['Blameless incident reviews encourage people to report problems early.', true],
    ],
  ],
  'DATA-150': [
    [
      'Write basic Python with variables, collections, loops and functions.',
      ['Which Python type stores key–value pairs?', 'Dictionary', 'List', 'Tuple', 'String'],
      [
        'What does a function let you do?',
        'Reuse a block of code by name',
        'Store a single number',
        'Comment out code',
        'Install a library',
      ],
      ['In a notebook, you can run code one cell at a time.', true],
    ],
    [
      'Load and select data with pandas.',
      [
        'In pandas, a two-dimensional table of data is a:',
        'DataFrame',
        'Series',
        'Dictionary',
        'Notebook',
      ],
      [
        'Which function reads a CSV file into pandas?',
        'pd.read_csv()',
        'pd.open()',
        'pd.load_table()',
        'pd.import_csv()',
      ],
      ['A pandas Series holds a single column of values.', true],
    ],
    [
      'Clean data by handling missing values, types and duplicates.',
      [
        'Which method removes rows with missing values?',
        'dropna()',
        'fillna()',
        'drop_duplicates()',
        'astype()',
      ],
      [
        'Why convert a text column of dates to a date type?',
        'So you can sort, filter and calculate with the dates correctly',
        'Only to make the file smaller',
        'Because pandas cannot display text',
        'To remove duplicates',
      ],
      ['Duplicate rows can make totals look larger than they really are.', true],
    ],
    [
      'Summarise, group and join data to answer questions.',
      [
        'Which method gives summary statistics for numeric columns?',
        'describe()',
        'head()',
        'info()',
        'merge()',
      ],
      [
        'To total sales by region you would use:',
        'groupby("region") followed by sum()',
        'sort_values("region")',
        'dropna()',
        'rename()',
      ],
      ['merge() combines two DataFrames using a shared column.', true],
    ],
    [
      'Choose and format charts that communicate clearly.',
      [
        'Which chart best shows a trend over time?',
        'Line chart',
        'Pie chart',
        'Scatter plot of unrelated values',
        'Table of raw numbers',
      ],
      [
        'A histogram shows:',
        'How values are spread across ranges',
        'Parts of a whole',
        'A single total',
        'Only relationships between categories',
      ],
      ['Using colour alone to tell series apart works for every reader.', false],
    ],
    [
      'Present an analysis as a clear, evidence-based story.',
      [
        'A good data story usually starts with:',
        'The main finding',
        'Every step of the code',
        'The raw data file',
        'A list of libraries used',
      ],
      [
        'Which makes a report easier for others to reuse?',
        'Clear notes on data sources and steps taken',
        'Hiding the method',
        'Only screenshots of charts',
        'Leaving out units',
      ],
      ['Correlation between two measures always proves that one causes the other.', false],
    ],
  ],
  'CLOUD-120': [
    [
      'Explain cloud service models and regions.',
      [
        'Which is an example of Software as a Service (SaaS)?',
        'A web-based email service',
        'A rented virtual machine',
        'A managed platform for your own code',
        'A physical server in your office',
      ],
      [
        'An availability zone is:',
        'One or more separate data centres within a region',
        'A pricing plan',
        'A type of database',
        'A security certificate',
      ],
      ['Moving to the cloud removes the need to think about system design.', false],
    ],
    [
      'Choose between virtual machines, containers and serverless.',
      [
        'Serverless functions are charged mainly for:',
        'The time your code actually runs',
        'A fixed monthly server fee',
        'The number of developers',
        'Disk space only',
      ],
      [
        'Containers are useful because they:',
        'Package an application with everything it needs to run',
        'Replace the need for code',
        'Only run on one laptop',
        'Store backups',
      ],
      ['A virtual machine behaves like a full server you can configure.', true],
    ],
    [
      'Select suitable storage and plan backups.',
      [
        'Which storage type suits photos and videos for a website?',
        'Object storage',
        'Block storage attached to one virtual machine',
        'A spreadsheet',
        'Local browser storage',
      ],
      [
        'With a managed database service, the provider handles:',
        'Routine upkeep such as patching and backups',
        'Your data model design',
        'Your application’s business rules',
        'Who in your company may see the data',
      ],
      ['A backup you have never tried to restore may not work when you need it.', true],
    ],
    [
      'Describe virtual networks, load balancing and content delivery.',
      [
        'A load balancer:',
        'Spreads incoming traffic across several servers',
        'Encrypts hard drives',
        'Stores user passwords',
        'Writes application code',
      ],
      [
        'A content delivery network speeds up a site by:',
        'Serving content from locations near users',
        'Removing images',
        'Compressing the database',
        'Turning off security',
      ],
      ['A virtual network lets you keep some resources private from the internet.', true],
    ],
    [
      'Apply the shared responsibility model and least privilege.',
      [
        'Under the shared responsibility model, the customer usually controls:',
        'Who has access to their data and accounts',
        'Physical security of the data centre',
        'The provider’s power supply',
        'Cooling the servers',
      ],
      [
        'Least privilege means:',
        'Giving each person only the access they need',
        'Giving everyone admin rights',
        'Removing all passwords',
        'Sharing one account across a team',
      ],
      ['Data should be encrypted both at rest and in transit.', true],
    ],
    [
      'Monitor cloud systems and keep costs under control.',
      [
        'Which pricing option is cheapest but can be interrupted?',
        'Spot capacity',
        'On-demand',
        'Reserved',
        'Dedicated hosts',
      ],
      [
        'Why set up monitoring alerts?',
        'To spot problems before users report them',
        'To raise the monthly bill',
        'To replace backups',
        'To slow down deployments',
      ],
      ['Unused cloud resources keep costing money until they are switched off.', true],
    ],
  ],
  'ESG-130': [
    [
      'Explain ESG and why stakeholders expect it.',
      ['In ESG, the “G” stands for:', 'Governance', 'Growth', 'Green', 'Global'],
      [
        'Which group most often uses ESG reports to make investment decisions?',
        'Investors',
        'Website visitors',
        'Delivery drivers',
        'Competitors’ suppliers',
      ],
      ['Climate targets are based on scientific evidence about global warming.', true],
    ],
    [
      'Classify emissions by scope and calculate CO₂e.',
      [
        'Emissions from electricity a company buys are:',
        'Scope 2',
        'Scope 1',
        'Scope 3',
        'Not counted',
      ],
      [
        'An emission factor converts:',
        'Activity data, such as kWh used, into CO₂e',
        'Euros into dollars',
        'Employees into teams',
        'Targets into budgets',
      ],
      ['Scope 3 covers emissions in the wider value chain, such as suppliers.', true],
    ],
    [
      'Describe the main reporting frameworks and materiality.',
      [
        'A materiality assessment helps a company decide:',
        'Which topics matter most to report on',
        'Its share price',
        'Its office layout',
        'Its holiday calendar',
      ],
      [
        'The ISSB standards focus mainly on:',
        'Sustainability information useful to investors',
        'Employee holiday rules',
        'Product pricing',
        'Office safety signage',
      ],
      ['Reporting requirements are identical in every country.', false],
    ],
    [
      'Set targets and plan reductions across operations and suppliers.',
      [
        'A science-based target is:',
        'An emissions goal in line with what climate science says is needed',
        'Any target the board likes',
        'A sales target',
        'A target set by competitors',
      ],
      [
        'Working with suppliers matters most for reducing:',
        'Scope 3 emissions',
        'Scope 1 emissions only',
        'Office rent',
        'Payroll costs',
      ],
      ['Switching to renewable electricity can reduce Scope 2 emissions.', true],
    ],
    [
      'Explain the social and governance pillars of ESG.',
      [
        'Human rights due diligence in supply chains means:',
        'Identifying and addressing risks of harm to workers',
        'Choosing the cheapest supplier',
        'Auditing only your own office',
        'Ignoring overseas suppliers',
      ],
      [
        'Who is ultimately accountable for overseeing ESG risks?',
        'The board',
        'The newest employee',
        'Customers',
        'Competitors',
      ],
      ['Diversity data should be collected with care for privacy and consent.', true],
    ],
    [
      'Produce reliable ESG reports and avoid greenwashing.',
      [
        'Greenwashing means:',
        'Making misleading claims about environmental performance',
        'Painting offices green',
        'Recycling paper',
        'Planting trees on site',
      ],
      [
        'Independent assurance of an ESG report:',
        'Gives readers more confidence that the figures are reliable',
        'Replaces the need for data',
        'Is the same as marketing',
        'Guarantees a higher share price',
      ],
      ['Vague claims such as “eco-friendly” without evidence can be greenwashing.', true],
    ],
  ],
};

const PASS_MARK_PERCENT = 70;
const MODULE_MINUTES = 10;
const COURSE_MINUTES = 20;

/** Single-choice options rotate so the correct answer is not always in the same place. */
function itemFor(question: Question, objectiveId: string, n: number) {
  const [stem, ...rest] = question;
  if (typeof rest[0] === 'boolean') {
    return {
      question: { type: 'TRUE_FALSE' as const, stem, answer: rest[0] },
      marks: 1,
      objectiveIds: [objectiveId],
    };
  }
  const texts = rest as string[];
  const options = texts.map((text, i) => ({ id: randomUUID(), text, isCorrect: i === 0 }));
  const shift = n % options.length;
  return {
    question: {
      type: 'SINGLE_CHOICE' as const,
      stem,
      options: [...options.slice(shift), ...options.slice(0, shift)],
    },
    marks: 2,
    objectiveIds: [objectiveId],
  };
}

/** Publishes a pre-assessment, then a post-assessment with the same questions. */
async function publishPair(
  actor: Actor,
  courseId: string,
  moduleId: string | null,
  label: string,
  items: ReturnType<typeof itemFor>[],
  minutes: number,
) {
  const stages =
    moduleId === null
      ? (['COURSE_PRE', 'COURSE_POST'] as const)
      : (['MODULE_PRE', 'MODULE_POST'] as const);
  const pre = await createAssessment(database, actor, courseId, {
    stage: stages[0],
    moduleId,
    title: `${label} pre-assessment`,
  });
  for (const item of items) await addItem(database, actor, pre.id, item);
  const settings = { passMarkPercent: PASS_MARK_PERCENT, timeLimitMinutes: minutes };
  await updateDraftSettings(database, actor, pre.id, { ...settings, pairingMode: null });
  await publishAssessment(database, actor, pre.id);
  const post = await createAssessment(database, actor, courseId, {
    stage: stages[1],
    moduleId,
    title: `${label} post-assessment`,
  });
  await updateDraftSettings(database, actor, post.id, {
    ...settings,
    pairingMode: 'SAME_QUESTIONS',
  });
  await copyPreQuestions(database, actor, post.id);
  await publishAssessment(database, actor, post.id);
}

/** Adds objectives and published course and module pre/post assessments to a course without any. */
async function seedAssessments(actor: Actor, course: DemoCourse) {
  const quizzes = QUIZZES[course.code] ?? [];
  const [row] = await database.db
    .select({ id: courses.id })
    .from(courses)
    .where(eq(courses.code, course.code));
  if (row === undefined) return;
  const [existing] = await database.db
    .select({ id: assessments.id })
    .from(assessments)
    .where(eq(assessments.courseId, row.id))
    .limit(1);
  if (existing !== undefined) {
    logger.info({ code: course.code }, 'course already has assessments; skipped');
    return;
  }
  const liveModules = await database.db
    .select({ id: modules.id, title: modules.title })
    .from(modules)
    .where(and(eq(modules.courseId, row.id), isNull(modules.archivedAt)))
    .orderBy(asc(modules.position));
  const courseItems: ReturnType<typeof itemFor>[] = [];
  for (const [m, [objective, ...questions]] of quizzes.entries()) {
    const module = liveModules[m];
    if (module === undefined) throw new Error(`${course.code} has no module ${m + 1}`);
    const { id: objectiveId } = await createObjective(database, actor, row.id, {
      statement: objective,
    });
    const items = questions.map((q, n) => itemFor(q, objectiveId, m + n));
    await publishPair(actor, row.id, module.id, `Module ${m + 1}`, items, MODULE_MINUTES);
    const [first] = questions;
    if (first !== undefined) courseItems.push(itemFor(first, objectiveId, m + 1));
  }
  await publishPair(actor, row.id, null, 'Course', courseItems, COURSE_MINUTES);
  logger.info({ code: course.code }, 'assessments published');
}

const LEARNER = { name: 'Daniel Mensah', email: 'daniel.mensah@example.com' };
const VIDEO_SECONDS = 8;
const RECORDING_CONCURRENCY = 6;
const VERIFY_TIMEOUT_MS = 10 * 60_000;

const config = loadWorkerConfig();
if (config.NODE_ENV === 'production') {
  throw new Error('seed-demo-courses is for development databases only.');
}
const logger = pino(loggerOptions(config.LOG_LEVEL, 'seed-demo-courses'));
const database = createDatabase({
  url: config.DATABASE_URL,
  poolMax: 2,
  applicationName: 'elearning-cli',
  logger,
});
const storage = createStorage(config);
const jobs = await startJobQueue(config.DATABASE_URL, (err) => {
  logger.error({ err }, 'job queue error');
});

function escape(text: string): string {
  return text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** A title card for one lesson: course, module outline with this topic highlighted, a progress bar. */
function lessonHtml(course: DemoCourse, moduleIndex: number, topicIndex: number): string {
  const [moduleTitle, , moduleTopics] = course.modules[moduleIndex] ?? ['', '', []];
  const [title, description] = moduleTopics[topicIndex] ?? ['', ''];
  const outline = moduleTopics
    .map(
      ([t], i) =>
        `<li class="${i === topicIndex ? 'now' : ''}"><span>${moduleIndex + 1}.${i + 1}</span>${escape(t)}</li>`,
    )
    .join('');
  return `<!doctype html><html><head><style>
  * { box-sizing: border-box; margin: 0; }
  body { width: 1280px; height: 720px; overflow: hidden; background: #0f2420; color: #fff;
    font-family: 'Segoe UI', system-ui, sans-serif; display: grid; grid-template-columns: 1fr 26rem; }
  main { padding: 64px; display: grid; align-content: center; gap: 24px; }
  .eyebrow { color: #6fd4c0; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; font-size: 18px; }
  h1 { font-size: 60px; line-height: 1.1; letter-spacing: -.02em; animation: rise .8s cubic-bezier(.16,1,.3,1) both; }
  p { color: #b9cbc6; font-size: 26px; max-width: 34ch; animation: rise .8s .3s cubic-bezier(.16,1,.3,1) both; }
  aside { background: #1a3631; padding: 64px 40px; display: grid; align-content: center; gap: 20px; }
  aside h2 { font-size: 18px; color: #b9cbc6; font-weight: 600; }
  ol { list-style: none; padding: 0; display: grid; gap: 14px; }
  li { display: flex; gap: 14px; font-size: 20px; color: #b9cbc6; padding: 12px 14px; border-radius: 10px; }
  li span { color: #6fd4c0; font-weight: 700; }
  li.now { background: #0b6a60; color: #fff; }
  .bar { position: absolute; left: 0; bottom: 0; height: 8px; width: 100%; background: #6fd4c0;
    transform-origin: left; animation: grow ${VIDEO_SECONDS}s linear both; }
  @keyframes rise { from { opacity: 0; transform: translateY(24px); } }
  @keyframes grow { from { transform: scaleX(0); } }
</style></head><body>
  <main>
    <div class="eyebrow">${escape(course.code)} · Lesson ${moduleIndex + 1}.${topicIndex + 1}</div>
    <h1>${escape(title)}</h1>
    <p>${escape(description)}</p>
  </main>
  <aside><h2>Module ${moduleIndex + 1}: ${escape(moduleTitle)}</h2><ol>${outline}</ol></aside>
  <div class="bar"></div>
</body></html>`;
}

async function recordVideos(course: DemoCourse): Promise<Map<string, string>> {
  const { chromium } = await import('playwright');
  const dir = join(tmpdir(), 'elearning-demo-videos', course.code);
  await mkdir(dir, { recursive: true });
  const jobsToRun = course.modules.flatMap(([, , moduleTopics], m) =>
    moduleTopics.map((_, t) => ({ m, t })),
  );
  const paths = new Map<string, string>();
  const browser = await chromium.launch();
  try {
    let next = 0;
    const worker = async () => {
      for (let job = jobsToRun[next++]; job !== undefined; job = jobsToRun[next++]) {
        const context = await browser.newContext({
          viewport: { width: 1280, height: 720 },
          recordVideo: { dir, size: { width: 1280, height: 720 } },
        });
        const page = await context.newPage();
        await page.setContent(lessonHtml(course, job.m, job.t));
        await page.waitForTimeout(VIDEO_SECONDS * 1000);
        const video = page.video();
        await context.close();
        if (video === null) throw new Error('no video recorded');
        paths.set(`${job.m}.${job.t}`, await video.path());
      }
    };
    await Promise.all(Array.from({ length: RECORDING_CONCURRENCY }, worker));
  } finally {
    await browser.close();
  }
  return paths;
}

async function uploadVideo(actor: Actor, topicId: string, path: string, title: string) {
  const sizeBytes = (await stat(path)).size;
  const filename = `${title.replace(/[^A-Za-z0-9]+/g, '-').toLowerCase()}.webm`;
  const { fileId, partCount } = await startUpload(database, storage, actor, topicId, {
    filename,
    sizeBytes,
  });
  if (partCount !== 1) throw new Error(`expected one part for ${filename}`);
  const { parts } = await presignParts(database, storage, fileId, [1]);
  const response = await fetch(parts[0]?.url ?? '', { method: 'PUT', body: await readFile(path) });
  const etag = response.headers.get('etag');
  if (!response.ok || etag === null) throw new Error(`upload failed (${response.status})`);
  await completeUpload(database, storage, jobs, actor, fileId, {
    topicId,
    title: 'Video lesson',
    description: `${title} (${VIDEO_SECONDS}-second demo clip)`,
    isRequired: true,
    parts: [{ partNumber: 1, etag }],
  });
}

async function waitForVerification(courseId: string) {
  const deadline = Date.now() + VERIFY_TIMEOUT_MS;
  for (;;) {
    const files = await database.db
      .select({ status: fileObjects.status })
      .from(fileObjects)
      .innerJoin(learningResources, eq(learningResources.fileObjectId, fileObjects.id))
      .innerJoin(topics, eq(topics.id, learningResources.topicId))
      .innerJoin(modules, eq(modules.id, topics.moduleId))
      .where(eq(modules.courseId, courseId));
    if (files.some((f) => f.status === 'REJECTED')) throw new Error('a video was rejected');
    if (files.every((f) => f.status === 'AVAILABLE')) return;
    if (Date.now() > deadline)
      throw new Error('videos not verified in time: is the worker running?');
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
}

async function seedCourse(actor: Actor, course: DemoCourse) {
  const [existing] = await database.db
    .select({ id: courses.id })
    .from(courses)
    .where(eq(courses.code, course.code));
  if (existing !== undefined) {
    logger.info({ code: course.code }, 'course already exists; skipped');
    return;
  }
  logger.info({ code: course.code }, 'recording lesson videos');
  const videos = await recordVideos(course);
  const { code, title, summary, description } = course;
  const created = await createCourse(database, actor, { code, title, summary, description });
  for (const [m, [moduleTitle, moduleDescription, moduleTopics]] of course.modules.entries()) {
    const withModule = await addModule(database, actor, created.id, {
      title: moduleTitle,
      description: moduleDescription,
    });
    const moduleId = withModule.modules.at(-1)?.id ?? '';
    for (const [t, [title, description]] of moduleTopics.entries()) {
      const withTopic = await addTopic(database, actor, moduleId, { title, description });
      const topicId = withTopic.modules.find((x) => x.id === moduleId)?.topics.at(-1)?.id ?? '';
      await uploadVideo(actor, topicId, videos.get(`${m}.${t}`) ?? '', title);
    }
  }
  logger.info({ code: course.code }, 'waiting for the worker to verify the videos');
  await waitForVerification(created.id);
  await changeCourseStatus(database, actor, created.id, 'publish');
  logger.info({ code: course.code }, 'course published');
}

async function seedLearner(actor: Actor) {
  const [existing] = await database.db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, LEARNER.email));
  if (existing !== undefined) {
    logger.info('demo Learner already exists; skipped');
    return;
  }
  const password = randomBytes(18).toString('base64url');
  const passwordHash = await hashPassword(password);
  await database.transaction(async ({ db }) => {
    const [user] = await db
      .insert(users)
      .values({ ...LEARNER, role: 'LEARNER', status: 'ACTIVE', emailVerified: true })
      .returning({ id: users.id });
    if (user === undefined) throw new Error('Learner could not be created');
    await db.insert(accounts).values({
      userId: user.id,
      accountId: user.id,
      providerId: 'credential',
      password: passwordHash,
    });
    await recordAudit(db, actor, {
      action: 'user.demo_seeded',
      entityType: 'user',
      entityId: user.id,
    });
  });
  await appendFile(
    new URL('../../../../.env.demo', import.meta.url),
    `\n# Unenrolled demo Learner, added by seed-demo-courses\nDEMO_NEW_LEARNER_NAME=${LEARNER.name}\nDEMO_NEW_LEARNER_EMAIL=${LEARNER.email}\nDEMO_NEW_LEARNER_PASSWORD=${password}\n`,
  );
  logger.info('demo Learner created; sign-in details appended to .env.demo');
}

try {
  const [admin] = await database.db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.role, 'ADMIN'), inArray(users.status, ['ACTIVE'])))
    .orderBy(users.createdAt)
    .limit(1);
  if (admin === undefined) throw new Error('Create the first Admin before seeding demo courses.');
  const actor: Actor = {
    actorUserId: admin.id,
    requestId: 'cli:seed-demo-courses',
    ipAddress: null,
  };
  for (const course of COURSES) await seedCourse(actor, course);
  for (const course of COURSES) await seedAssessments(actor, course);
  await seedLearner(actor);
} catch (err) {
  logger.fatal({ err }, 'demo seed failed');
  process.exitCode = 1;
} finally {
  await jobs.stop();
  await database.close();
}
