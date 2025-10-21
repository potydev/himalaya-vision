'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { gsap } from 'gsap';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const supabase = createClient(supabaseUrl, supabaseKey);

interface Correction {
  type: string;
  original_word: string;
  suggested_word: string;
  explanation: string;
}

interface WritingStats {
  words: number;
  characters: number;
  charactersNoSpaces: number;
  paragraphs: number;
  sentences: number;
  readingTime: number;
  speakingTime: number;
  issues: number;
  readabilityScore: number;
  gradeLevel: string;
}

interface WritingGoal {
  id: string;
  type: 'words' | 'characters' | 'time';
  target: number;
  current: number;
  deadline: string;
  completed: boolean;
}

export default function Home() {
  const [inputText, setInputText] = useState('');
  const [correctedText, setCorrectedText] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [corrections, setCorrections] = useState<Correction[]>([]);
  const [selectedCorrectionIndex, setSelectedCorrectionIndex] = useState<number | null>(null);
  const [showStats, setShowStats] = useState(false);
  const [isDarkTheme, setIsDarkTheme] = useState(true);
  const [selectedLanguage, setSelectedLanguage] = useState<'en' | 'id'>('en');
  const [isRealTimeChecking, setIsRealTimeChecking] = useState(true);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [writingGoals, setWritingGoals] = useState<WritingGoal[]>([]);
  const [showGoals, setShowGoals] = useState(false);
  const [aiSuggestions, setAiSuggestions] = useState<string[]>([]);
  const [showAiAssistant, setShowAiAssistant] = useState(false);
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiResponse, setAiResponse] = useState('');
  const [isAiLoading, setIsAiLoading] = useState(false);
  const [shareUrl, setShareUrl] = useState('');
  const [showShareModal, setShowShareModal] = useState(false);
  const [notifications, setNotifications] = useState<Array<{id: string, message: string, type: 'success' | 'error' | 'info'}>>([]);

  const containerRef = useRef(null);
  const particlesRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  const suggestionsRef = useRef<HTMLDivElement>(null);
  const speechSynthesis = useRef<SpeechSynthesisUtterance | null>(null);
  const debounceTimeout = useRef<NodeJS.Timeout | null>(null);

  const addNotification = useCallback((message: string, type: 'success' | 'error' | 'info' = 'info') => {
    const id = Date.now().toString();
    setNotifications(prev => [...prev, { id, message, type }]);
    
    // Auto remove after 5 seconds
    setTimeout(() => {
      setNotifications(prev => prev.filter(n => n.id !== id));
    }, 5000);
  }, []);

  const checkGrammar = useCallback(async () => {
    if (!inputText.trim()) return;

    setIsLoading(true);
    setCorrectedText('');
    setCorrections([]);
    setSelectedCorrectionIndex(null);

    try {
      const genAI = new GoogleGenerativeAI(process.env.NEXT_PUBLIC_GEMINI_API_KEY!);
      const model = genAI.getGenerativeModel({ model: 'gemini-2.5-flash' });

      const languageInstruction = selectedLanguage === 'id' 
        ? 'Analyze this Indonesian text and provide corrections in Indonesian language.'
        : 'Analyze this English text and provide corrections in English language.';

      const prompt = `You are a professional grammar checker. ${languageInstruction} Analyze the following text and provide a corrected version with proper grammar, spelling, punctuation, and style improvements. Your response MUST be a valid JSON object with the following structure:
{
  "original_text": "${inputText}",
  "corrected_text": "<corrected text>",
  "corrections": [
    {
      "type": "<type of error: Grammar, Spelling, Punctuation, or Style>",
      "original_word": "<the original word or phrase>",
      "suggested_word": "<the suggested correction>",
      "explanation": "<brief explanation of the correction>"
    }
  ],
  "writing_style_analysis": {
    "tone": "<formal/informal/neutral>",
    "clarity": "<score 1-10>",
    "conciseness": "<score 1-10>",
    "suggestions": ["<suggestion 1>", "<suggestion 2>"]
  }
}
If there are no corrections, the 'corrections' array should be empty. Only return the JSON object, no additional text.

Text to analyze: ${inputText}`;

      const result = await model.generateContent(prompt);
      const response = await result.response;
      let responseText = response.text();
      
      responseText = responseText.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
      const parsedResponse = JSON.parse(responseText);

      setCorrectedText(parsedResponse.corrected_text);
      setCorrections(parsedResponse.corrections || []);
      setAiSuggestions(parsedResponse.writing_style_analysis?.suggestions || []);

      // Animate corrections appearing
      if (parsedResponse.corrections && parsedResponse.corrections.length > 0) {
        setTimeout(() => {
          const cards = document.querySelectorAll('.correction-card');
          gsap.fromTo(
            cards,
            { y: 50, opacity: 0, scale: 0.8 },
            { 
              y: 0, 
              opacity: 1, 
              scale: 1, 
              duration: 0.6, 
              stagger: 0.1, 
              ease: 'back.out(1.7)' 
            }
          );
        }, 100);
      }

      // Save to Supabase
      await supabase.from('grammar_checks').insert([
        {
          input_text: inputText,
          corrected_text: parsedResponse.corrected_text,
          corrections_data: parsedResponse.corrections,
          language: selectedLanguage,
          writing_style: parsedResponse.writing_style_analysis,
        },
      ]);

      addNotification(
        `Found ${parsedResponse.corrections?.length || 0} issues and provided suggestions!`, 
        'success'
      );
    } catch (error) {
      console.error('Error checking grammar:', error);
      setCorrectedText('Error: Unable to check grammar. Please try again.');
      addNotification('Failed to check grammar. Please try again.', 'error');
    } finally {
      setIsLoading(false);
    }
  }, [inputText, selectedLanguage, addNotification]);

  // Real-time checking with debouncing
  const debouncedCheckGrammar = useCallback(() => {
    if (debounceTimeout.current) {
      clearTimeout(debounceTimeout.current);
    }
    
    debounceTimeout.current = setTimeout(() => {
      if (isRealTimeChecking && inputText.trim().length > 10) {
        checkGrammar();
      }
    }, 2000);
  }, [inputText, isRealTimeChecking, checkGrammar]);

  useEffect(() => {
    debouncedCheckGrammar();
  }, [inputText, debouncedCheckGrammar]);

  useEffect(() => {
    // Create floating particles
    createParticles();
    
    // Entrance animations
    gsap.fromTo(
      containerRef.current,
      { opacity: 0 },
      { opacity: 1, duration: 1, ease: 'power2.out' }
    );

    gsap.fromTo(
      editorRef.current,
      { x: -100, opacity: 0 },
      { x: 0, opacity: 1, duration: 1.2, delay: 0.3, ease: 'power3.out' }
    );

    gsap.fromTo(
      suggestionsRef.current,
      { x: 100, opacity: 0 },
      { x: 0, opacity: 1, duration: 1.2, delay: 0.5, ease: 'power3.out' }
    );

    // Load writing goals from localStorage
    const savedGoals = localStorage.getItem('writingGoals');
    if (savedGoals) {
      setWritingGoals(JSON.parse(savedGoals));
    }
  }, []);

  const createParticles = () => {
    if (!particlesRef.current) return;
    
    for (let i = 0; i < 50; i++) {
      const particle = document.createElement('div');
      particle.className = 'particle';
      particle.style.left = `${Math.random() * 100}%`;
      particle.style.top = `${Math.random() * 100}%`;
      particle.style.animationDelay = `${Math.random() * 5}s`;
      particlesRef.current.appendChild(particle);
    }
  };

  const speakText = (text: string) => {
    if (isSpeaking) {
      window.speechSynthesis.cancel();
      setIsSpeaking(false);
      addNotification('Speech stopped', 'info');
      return;
    }

    if (speechSynthesis.current) {
      window.speechSynthesis.cancel();
    }

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 0.8;
    utterance.pitch = 1;
    utterance.volume = 0.8;
    utterance.lang = selectedLanguage === 'id' ? 'id-ID' : 'en-US';

    utterance.onstart = () => {
      setIsSpeaking(true);
      addNotification('Speech started', 'info');
    };
    utterance.onend = () => {
      setIsSpeaking(false);
      addNotification('Speech completed', 'success');
    };
    utterance.onerror = () => {
      setIsSpeaking(false);
      addNotification('Speech error occurred', 'error');
    };

    speechSynthesis.current = utterance;
    window.speechSynthesis.speak(utterance);
  };

  const acceptCorrection = (correction: Correction, index: number) => {
    const newText = inputText.replace(correction.original_word, correction.suggested_word);
    setInputText(newText);
    
    // Animate card removal
    const card = document.querySelector(`[data-correction-id="${index}"]`);
    if (card) {
      gsap.to(card, {
        x: 100,
        opacity: 0,
        duration: 0.4,
        ease: 'power2.in',
        onComplete: () => {
          setCorrections(corrections.filter((_, i) => i !== index));
        }
      });
    }
    addNotification(`Correction applied: "${correction.original_word}" → "${correction.suggested_word}"`, 'success');
  };

  const dismissCorrection = (index: number) => {
    const card = document.querySelector(`[data-correction-id="${index}"]`);
    if (card) {
      gsap.to(card, {
        x: -100,
        opacity: 0,
        duration: 0.4,
        ease: 'power2.in',
        onComplete: () => {
          setCorrections(corrections.filter((_, i) => i !== index));
        }
      });
    }
    addNotification('Correction dismissed', 'info');
  };

  const getTypeIcon = (type: string) => {
    switch (type.toLowerCase()) {
      case 'grammar': return '📝';
      case 'spelling': return '✏️';
      case 'punctuation': return '❗';
      case 'style': return '🎨';
      default: return '💡';
    }
  };

  const getTypeColor = (type: string) => {
    switch (type.toLowerCase()) {
      case 'grammar': return 'from-red-500 to-orange-500';
      case 'spelling': return 'from-yellow-500 to-amber-500';
      case 'punctuation': return 'from-blue-500 to-cyan-500';
      case 'style': return 'from-green-500 to-emerald-500';
      default: return 'from-purple-500 to-pink-500';
    }
  };

  const calculateStats = (): WritingStats => {
    const words = inputText.split(/\s+/).filter(w => w.length > 0).length;
    const characters = inputText.length;
    const charactersNoSpaces = inputText.replace(/\s/g, '').length;
    const paragraphs = inputText.split(/\n\s*\n/).filter(p => p.trim().length > 0).length;
    const sentences = inputText.split(/[.!?]+/).filter(s => s.trim().length > 0).length;
    const readingTime = Math.ceil(words / 200);
    const speakingTime = Math.ceil(words / 150);
    
    // Simple readability score calculation
    const avgWordsPerSentence = words / sentences || 0;
    const avgSyllablesPerWord = 1.5; // Simplified
    const readabilityScore = Math.max(0, Math.min(100, 206.835 - (1.015 * avgWordsPerSentence) - (84.6 * avgSyllablesPerWord)));
    
    let gradeLevel = 'Elementary';
    if (readabilityScore < 30) gradeLevel = 'Graduate';
    else if (readabilityScore < 50) gradeLevel = 'College';
    else if (readabilityScore < 60) gradeLevel = 'High School';
    else if (readabilityScore < 70) gradeLevel = 'Middle School';
    else if (readabilityScore < 80) gradeLevel = 'Elementary';

    return {
      words,
      characters,
      charactersNoSpaces,
      paragraphs,
      sentences,
      readingTime,
      speakingTime,
      issues: corrections.length,
      readabilityScore: Math.round(readabilityScore),
      gradeLevel
    };
  };

  const addWritingGoal = () => {
    const newGoal: WritingGoal = {
      id: Date.now().toString(),
      type: 'words',
      target: 500,
      current: 0,
      deadline: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
      completed: false
    };
    const updatedGoals = [...writingGoals, newGoal];
    setWritingGoals(updatedGoals);
    localStorage.setItem('writingGoals', JSON.stringify(updatedGoals));
    addNotification('New writing goal added!', 'success');
  };


  const deleteWritingGoal = (id: string) => {
    const updatedGoals = writingGoals.filter(goal => goal.id !== id);
    setWritingGoals(updatedGoals);
    localStorage.setItem('writingGoals', JSON.stringify(updatedGoals));
    addNotification('Writing goal deleted!', 'info');
  };

  const exportToPDF = () => {
    // Simple PDF export implementation
    const element = document.createElement('div');
    element.innerHTML = `
      <h1>Grammar Checker Report</h1>
      <h2>Original Text:</h2>
      <p>${inputText}</p>
      <h2>Corrected Text:</h2>
      <p>${correctedText}</p>
      <h2>Corrections:</h2>
      <ul>
        ${corrections.map(c => `<li><strong>${c.type}:</strong> "${c.original_word}" → "${c.suggested_word}" - ${c.explanation}</li>`).join('')}
      </ul>
    `;
    
    const printWindow = window.open('', '_blank');
    if (printWindow) {
      printWindow.document.write(`
        <html>
          <head><title>Grammar Checker Report</title></head>
          <body>${element.innerHTML}</body>
        </html>
      `);
      printWindow.document.close();
      printWindow.print();
      addNotification('PDF export opened in new window!', 'success');
    } else {
      addNotification('Failed to open PDF export. Please check popup blocker.', 'error');
    }
  };

  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (e) => {
        const text = e.target?.result as string;
        setInputText(text);
        addNotification(`File "${file.name}" loaded successfully!`, 'success');
      };
      reader.onerror = () => {
        addNotification('Failed to read file. Please try again.', 'error');
      };
      reader.readAsText(file);
    }
  };

  const askAI = async () => {
    if (!aiPrompt.trim()) return;

    setIsAiLoading(true);
    setAiResponse('');

    try {
      const genAI = new GoogleGenerativeAI(process.env.NEXT_PUBLIC_GEMINI_API_KEY!);
      const model = genAI.getGenerativeModel({ model: 'gemini-2.5-flash' });

      const prompt = `You are an AI writing assistant. Help the user with their writing needs. Current text: "${inputText}"

User question: ${aiPrompt}

Please provide helpful, constructive advice in ${selectedLanguage === 'id' ? 'Indonesian' : 'English'}.`;

      const result = await model.generateContent(prompt);
      const response = await result.response;
      const responseText = response.text();
      
      setAiResponse(responseText);
      addNotification('AI response generated successfully!', 'success');
    } catch (error) {
      console.error('Error asking AI:', error);
      setAiResponse('Sorry, I encountered an error. Please try again.');
      addNotification('Failed to get AI response. Please try again.', 'error');
    } finally {
      setIsAiLoading(false);
    }
  };

  const generateShareUrl = () => {
    const data = {
      text: inputText,
      correctedText: correctedText,
      corrections: corrections,
      timestamp: new Date().toISOString()
    };
    
    const encoded = btoa(JSON.stringify(data));
    const url = `${window.location.origin}?shared=${encoded}`;
    setShareUrl(url);
    setShowShareModal(true);
    
    // Copy to clipboard
    navigator.clipboard.writeText(url);
    addNotification('Share link copied to clipboard!', 'success');
  };

  const loadSharedContent = useCallback(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const shared = urlParams.get('shared');
    
    if (shared) {
      try {
        const data = JSON.parse(atob(shared));
        setInputText(data.text || '');
        setCorrectedText(data.correctedText || '');
        setCorrections(data.corrections || []);
        addNotification('Shared content loaded successfully!', 'success');
      } catch (error) {
        console.error('Error loading shared content:', error);
        addNotification('Failed to load shared content.', 'error');
      }
    }
  }, [addNotification]);

  useEffect(() => {
    loadSharedContent();
  }, [loadSharedContent]);

  const removeNotification = (id: string) => {
    setNotifications(prev => prev.filter(n => n.id !== id));
  };

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey) {
        switch (e.key) {
          case 'k':
            e.preventDefault();
            checkGrammar();
            break;
          case 's':
            e.preventDefault();
            if (correctedText) {
              navigator.clipboard.writeText(correctedText);
              addNotification('Corrected text copied to clipboard!', 'success');
            }
            break;
          case 't':
            e.preventDefault();
            setIsDarkTheme(!isDarkTheme);
            break;
          case 'r':
            e.preventDefault();
            setIsRealTimeChecking(!isRealTimeChecking);
            break;
          case 'g':
            e.preventDefault();
            setShowGoals(!showGoals);
            break;
          case 'a':
            e.preventDefault();
            setShowAiAssistant(!showAiAssistant);
            break;
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [correctedText, isDarkTheme, isRealTimeChecking, showGoals, showAiAssistant, checkGrammar, addNotification]);

  const stats = calculateStats();

  return (
    <div ref={containerRef} className={`min-h-screen transition-all duration-500 ${
      isDarkTheme 
        ? 'bg-gradient-to-br from-slate-950 via-indigo-950 to-slate-950 text-white' 
        : 'bg-gradient-to-br from-blue-50 via-indigo-50 to-purple-50 text-gray-900'
    } overflow-hidden relative`}>
      {/* Animated particles background */}
      <div ref={particlesRef} className="particles-container absolute inset-0 pointer-events-none overflow-hidden" />

      {/* Gradient orbs */}
      <div className={`absolute top-0 left-1/4 w-96 h-96 rounded-full blur-3xl animate-pulse-slow ${
        isDarkTheme 
          ? 'bg-gradient-to-r from-purple-600/30 to-pink-600/30' 
          : 'bg-gradient-to-r from-purple-300/50 to-pink-300/50'
      }`} />
      <div className={`absolute bottom-0 right-1/4 w-96 h-96 rounded-full blur-3xl animate-pulse-slow animation-delay-2000 ${
        isDarkTheme 
          ? 'bg-gradient-to-r from-cyan-600/30 to-blue-600/30' 
          : 'bg-gradient-to-r from-cyan-300/50 to-blue-300/50'
      }`} />

      {/* Main container */}
      <div className="relative z-10 min-h-screen flex flex-col">
        {/* Header */}
        <header className={`px-8 py-6 backdrop-blur-sm border-b transition-all duration-300 ${
          isDarkTheme 
            ? 'bg-white/5 border-white/10' 
            : 'bg-white/80 border-gray-200'
        }`}>
          <div className="max-w-7xl mx-auto flex items-center justify-between">
            <div className="flex items-center gap-4">
              <div className={`w-12 h-12 rounded-2xl flex items-center justify-center text-2xl shadow-lg ${
                isDarkTheme 
                  ? 'bg-gradient-to-br from-indigo-500 to-purple-600 shadow-purple-500/50' 
                  : 'bg-gradient-to-br from-indigo-400 to-purple-500 shadow-purple-400/50'
              }`}>
                ✨
              </div>
              <div>
                <h1 className={`text-2xl font-bold bg-gradient-to-r from-indigo-400 via-purple-400 to-pink-400 bg-clip-text text-transparent`}>
                  Himalaya Vision
                </h1>
                <p className={`text-xs ${isDarkTheme ? 'text-gray-400' : 'text-gray-600'}`}>AI-Powered Writing Assistant</p>
              </div>
            </div>
            
            <div className="flex items-center gap-4">
              {/* Language Selector */}
              <select
                value={selectedLanguage}
                onChange={(e) => {
                  setSelectedLanguage(e.target.value as 'en' | 'id');
                  addNotification(`Language switched to ${e.target.value === 'en' ? 'English' : 'Bahasa Indonesia'}`, 'info');
                }}
                className={`px-3 py-2 rounded-xl border transition-all duration-300 ${
                  isDarkTheme 
                    ? 'bg-white/10 border-white/20 text-white' 
                    : 'bg-white border-gray-300 text-gray-900'
                }`}
              >
                <option value="en">🇺🇸 English</option>
                <option value="id">🇮🇩 Bahasa Indonesia</option>
              </select>

              {/* Theme Toggle */}
              <button
                onClick={() => {
                  setIsDarkTheme(!isDarkTheme);
                  addNotification(`Switched to ${!isDarkTheme ? 'dark' : 'light'} theme`, 'info');
                }}
                className={`p-2 rounded-xl transition-all duration-300 ${
                  isDarkTheme 
                    ? 'bg-white/10 hover:bg-white/20' 
                    : 'bg-gray-200 hover:bg-gray-300'
                }`}
              >
                {isDarkTheme ? '🌙' : '☀️'}
              </button>

              {/* Real-time Toggle */}
              <button
                onClick={() => {
                  setIsRealTimeChecking(!isRealTimeChecking);
                  addNotification(`Real-time checking ${!isRealTimeChecking ? 'enabled' : 'disabled'}`, 'info');
                }}
                className={`px-3 py-2 rounded-xl transition-all duration-300 ${
                  isRealTimeChecking 
                    ? 'bg-green-500/20 text-green-400 border border-green-500/50' 
                    : 'bg-gray-500/20 text-gray-400 border border-gray-500/50'
                }`}
              >
                {isRealTimeChecking ? '⚡ Real-time' : '⏸️ Manual'}
              </button>

              <button
                onClick={() => {
                  setShowStats(!showStats);
                  addNotification(`Stats panel ${!showStats ? 'opened' : 'closed'}`, 'info');
                }}
                className={`px-4 py-2 rounded-xl backdrop-blur-md border transition-all duration-300 text-sm font-medium ${
                  isDarkTheme 
                    ? 'bg-white/10 border-white/20 hover:bg-white/20' 
                    : 'bg-white/80 border-gray-200 hover:bg-white'
                }`}
              >
                {showStats ? 'Hide Stats' : 'Show Stats'}
              </button>

              <button
                onClick={() => {
                  setShowGoals(!showGoals);
                  addNotification(`Goals panel ${!showGoals ? 'opened' : 'closed'}`, 'info');
                }}
                className={`px-4 py-2 rounded-xl backdrop-blur-md border transition-all duration-300 text-sm font-medium ${
                  isDarkTheme 
                    ? 'bg-white/10 border-white/20 hover:bg-white/20' 
                    : 'bg-white/80 border-gray-200 hover:bg-white'
                }`}
              >
                🎯 Goals
              </button>

              <button
                onClick={() => {
                  setShowAiAssistant(!showAiAssistant);
                  addNotification(`AI Assistant panel ${!showAiAssistant ? 'opened' : 'closed'}`, 'info');
                }}
                className={`px-4 py-2 rounded-xl backdrop-blur-md border transition-all duration-300 text-sm font-medium ${
                  isDarkTheme 
                    ? 'bg-white/10 border-white/20 hover:bg-white/20' 
                    : 'bg-white/80 border-gray-200 hover:bg-white'
                }`}
              >
                🤖 AI Assistant
              </button>

              <button
                onClick={() => {
                  generateShareUrl();
                  addNotification('Share link generated and copied to clipboard!', 'success');
                }}
                className={`px-4 py-2 rounded-xl backdrop-blur-md border transition-all duration-300 text-sm font-medium ${
                  isDarkTheme 
                    ? 'bg-white/10 border-white/20 hover:bg-white/20' 
                    : 'bg-white/80 border-gray-200 hover:bg-white'
                }`}
              >
                🔗 Share
              </button>
            </div>
          </div>
        </header>

        {/* Stats bar */}
        {showStats && (
          <div className={`px-8 py-4 backdrop-blur-sm border-b transition-all duration-300 ${
            isDarkTheme 
              ? 'bg-white/5 border-white/10' 
              : 'bg-white/80 border-gray-200'
          }`}>
            <div className="max-w-7xl mx-auto grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-4">
              <div className="text-center">
                <div className="text-2xl font-bold text-indigo-400">{stats.words}</div>
                <div className="text-xs text-gray-400">Words</div>
              </div>
              <div className="text-center">
                <div className="text-2xl font-bold text-purple-400">{stats.characters}</div>
                <div className="text-xs text-gray-400">Characters</div>
              </div>
              <div className="text-center">
                <div className="text-2xl font-bold text-pink-400">{stats.issues}</div>
                <div className="text-xs text-gray-400">Issues</div>
              </div>
              <div className="text-center">
                <div className="text-2xl font-bold text-cyan-400">{stats.readingTime} min</div>
                <div className="text-xs text-gray-400">Reading</div>
              </div>
              <div className="text-center">
                <div className="text-2xl font-bold text-green-400">{stats.readabilityScore}</div>
                <div className="text-xs text-gray-400">Readability</div>
              </div>
              <div className="text-center">
                <div className="text-2xl font-bold text-yellow-400">{stats.gradeLevel}</div>
                <div className="text-xs text-gray-400">Level</div>
              </div>
            </div>
          </div>
        )}

        {/* Writing Goals Panel */}
        {showGoals && (
          <div className={`px-8 py-4 backdrop-blur-sm border-b transition-all duration-300 ${
            isDarkTheme 
              ? 'bg-white/5 border-white/10' 
              : 'bg-white/80 border-gray-200'
          }`}>
            <div className="max-w-7xl mx-auto">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-lg font-semibold">Writing Goals</h3>
                <button
                  onClick={() => {
                    addWritingGoal();
                    addNotification('New writing goal added!', 'success');
                  }}
                  className="px-4 py-2 bg-gradient-to-r from-green-600 to-emerald-600 text-white rounded-xl hover:from-green-700 hover:to-emerald-700 transition-all duration-300"
                >
                  + Add Goal
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {writingGoals.map((goal) => (
                  <div key={goal.id} className={`p-4 rounded-xl border ${
                    isDarkTheme 
                      ? 'bg-white/5 border-white/10' 
                      : 'bg-white border-gray-200'
                  }`}>
                    <div className="flex items-center justify-between mb-2">
                      <span className="font-semibold capitalize">{goal.type}</span>
                      <button
                        onClick={() => {
                          deleteWritingGoal(goal.id);
                          addNotification('Writing goal deleted!', 'info');
                        }}
                        className="text-red-400 hover:text-red-300"
                      >
                        ✕
                      </button>
                    </div>
                    <div className="text-sm text-gray-400 mb-2">
                      {goal.current} / {goal.target}
                    </div>
                    <div className="w-full bg-gray-200 rounded-full h-2 mb-2">
                      <div 
                        className="bg-gradient-to-r from-green-500 to-emerald-500 h-2 rounded-full transition-all duration-300"
                        style={{ width: `${Math.min(100, (goal.current / goal.target) * 100)}%` }}
                      />
                    </div>
                    <div className="text-xs text-gray-400">
                      Due: {new Date(goal.deadline).toLocaleDateString()}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* AI Assistant Panel */}
        {showAiAssistant && (
          <div className={`px-8 py-4 backdrop-blur-sm border-b transition-all duration-300 ${
            isDarkTheme 
              ? 'bg-white/5 border-white/10' 
              : 'bg-white/80 border-gray-200'
          }`}>
            <div className="max-w-7xl mx-auto">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-lg font-semibold flex items-center gap-2">
                  <span className="text-2xl">🤖</span>
                  <span>AI Writing Assistant</span>
                </h3>
                <div className="text-sm text-gray-400">
                  Ask me anything about your writing!
                </div>
              </div>
              
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="space-y-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-400 mb-2">
                      Your Question
                    </label>
                    <textarea
                      value={aiPrompt}
                      onChange={(e) => setAiPrompt(e.target.value)}
                      placeholder={selectedLanguage === 'id' 
                        ? "Tanyakan apa saja tentang penulisan Anda..." 
                        : "Ask me anything about your writing..."
                      }
                      className={`w-full h-24 rounded-xl p-4 placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/50 transition-all duration-300 resize-none backdrop-blur-sm border ${
                        isDarkTheme 
                          ? 'bg-slate-900/50 text-white border-white/10' 
                          : 'bg-white/80 text-gray-900 border-gray-200'
                      }`}
                    />
                  </div>
                  
                  <button
                    onClick={() => {
                      askAI();
                      addNotification('AI is thinking...', 'info');
                    }}
                    disabled={isAiLoading || !aiPrompt.trim()}
                    className="w-full py-3 rounded-xl bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-700 hover:to-pink-700 disabled:from-gray-700 disabled:to-gray-800 text-white font-semibold shadow-lg transform hover:scale-[1.02] active:scale-[0.98] transition-all duration-300 disabled:scale-100 disabled:cursor-not-allowed"
                  >
                    {isAiLoading ? (
                      <span className="flex items-center justify-center gap-2">
                        <svg className="animate-spin h-5 w-5" viewBox="0 0 24 24">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                        </svg>
                        <span>Thinking...</span>
                      </span>
                    ) : (
                      <span className="flex items-center justify-center gap-2">
                        <span>✨</span>
                        <span>Ask AI</span>
                      </span>
                    )}
                  </button>

                  {aiSuggestions.length > 0 && (
                    <div className="mt-4">
                      <h4 className="text-sm font-semibold text-gray-400 mb-2">Writing Style Suggestions:</h4>
                      <div className="space-y-2">
                        {aiSuggestions.map((suggestion, index) => (
                          <div key={index} className={`p-3 rounded-xl border ${
                            isDarkTheme 
                              ? 'bg-white/5 border-white/10' 
                              : 'bg-white border-gray-200'
                          }`}>
                            <p className="text-sm text-gray-300">{suggestion}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-400 mb-2">
                    AI Response
                  </label>
                  <div className={`h-64 rounded-xl p-4 border overflow-y-auto ${
                    isDarkTheme 
                      ? 'bg-slate-900/50 border-white/10' 
                      : 'bg-white/80 border-gray-200'
                  }`}>
                    {aiResponse ? (
                      <div className="prose prose-sm max-w-none">
                        <p className="text-gray-300 whitespace-pre-wrap">{aiResponse}</p>
                      </div>
                    ) : (
                      <div className="flex items-center justify-center h-full text-gray-500">
                        <div className="text-center">
                          <div className="text-4xl mb-2">🤖</div>
                          <p>AI responses will appear here</p>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Main content */}
        <main className="flex-1 px-8 py-8">
          <div className="max-w-7xl mx-auto h-full">
            <div className="grid lg:grid-cols-2 gap-6 h-full">
              {/* Editor panel */}
              <div ref={editorRef} className="flex flex-col">
                <div className={`glass-card rounded-3xl p-6 flex-1 flex flex-col shadow-2xl ${
                  isDarkTheme ? 'glass-card-dark' : 'glass-card-light'
                }`}>
                  <div className="flex items-center justify-between mb-4">
                    <h2 className="text-lg font-semibold flex items-center gap-2">
                      <span className="text-2xl">📄</span>
                      <span>Your Text</span>
                    </h2>
                    <div className="flex items-center gap-2">
                      {corrections.length > 0 && (
                        <div className="flex items-center gap-2 px-3 py-1 rounded-full bg-gradient-to-r from-red-500/20 to-orange-500/20 border border-red-500/50">
                          <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
                          <span className="text-sm font-medium">{corrections.length} issues</span>
                        </div>
                      )}
                      {isRealTimeChecking && (
                        <div className="flex items-center gap-2 px-3 py-1 rounded-full bg-gradient-to-r from-green-500/20 to-emerald-500/20 border border-green-500/50">
                          <span className="w-2 h-2 rounded-full bg-green-500 animate-pulse" />
                          <span className="text-sm font-medium">Real-time</span>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex-1 relative">
                    <textarea
                      value={inputText}
                      onChange={(e) => setInputText(e.target.value)}
                      placeholder={selectedLanguage === 'id' 
                        ? "Mulai mengetik atau paste teks Anda di sini..." 
                        : "Start typing or paste your text here..."
                      }
                      className={`w-full h-full rounded-2xl p-6 placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/50 transition-all duration-300 resize-none backdrop-blur-sm border ${
                        isDarkTheme 
                          ? 'bg-slate-900/50 text-white border-white/10' 
                          : 'bg-white/80 text-gray-900 border-gray-200'
                      }`}
                      style={{ minHeight: '400px' }}
                    />
                  </div>

                  <div className="flex gap-2 mt-4">
                    <button
                      onClick={() => {
                        checkGrammar();
                        addNotification('Grammar checking started...', 'info');
                      }}
                      disabled={isLoading || !inputText.trim()}
                      className="flex-1 py-4 rounded-2xl bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 disabled:from-gray-700 disabled:to-gray-800 text-white font-bold shadow-lg shadow-indigo-500/30 transform hover:scale-[1.02] active:scale-[0.98] transition-all duration-300 disabled:scale-100 disabled:cursor-not-allowed relative overflow-hidden group"
                    >
                      <div className="absolute inset-0 bg-gradient-to-r from-white/0 via-white/20 to-white/0 translate-x-[-100%] group-hover:translate-x-[100%] transition-transform duration-1000" />
                      {isLoading ? (
                        <span className="flex items-center justify-center gap-3">
                          <svg className="animate-spin h-5 w-5" viewBox="0 0 24 24">
                            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                          </svg>
                          <span>Analyzing...</span>
                        </span>
                      ) : (
                        <span className="flex items-center justify-center gap-2">
                          <span>✨</span>
                          <span>Check Grammar</span>
                        </span>
                      )}
                    </button>

                    <button
                      onClick={() => {
                        speakText(correctedText || inputText);
                        addNotification(`Speech ${isSpeaking ? 'stopped' : 'started'}`, 'info');
                      }}
                      disabled={!inputText.trim()}
                      className="px-4 py-4 rounded-2xl bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-700 hover:to-blue-700 disabled:from-gray-700 disabled:to-gray-800 text-white font-bold shadow-lg transform hover:scale-[1.02] active:scale-[0.98] transition-all duration-300 disabled:scale-100 disabled:cursor-not-allowed"
                    >
                      {isSpeaking ? '⏸️' : '🔊'}
                    </button>
                  </div>

                  <div className="flex gap-2 mt-2">
                    <input
                      type="file"
                      accept=".txt,.md,.doc,.docx"
                      onChange={handleFileUpload}
                      className="hidden"
                      id="file-upload"
                    />
                    <label
                      htmlFor="file-upload"
                      onClick={() => addNotification('File upload dialog opened', 'info')}
                      className="flex-1 py-2 px-4 rounded-xl bg-gradient-to-r from-gray-600 to-gray-700 hover:from-gray-700 hover:to-gray-800 text-white text-sm font-semibold text-center cursor-pointer transition-all duration-300"
                    >
                      📁 Upload File
                    </label>
                    <button
                      onClick={() => {
                        exportToPDF();
                        addNotification('PDF export initiated...', 'info');
                      }}
                      disabled={!correctedText}
                      className="flex-1 py-2 px-4 rounded-xl bg-gradient-to-r from-orange-600 to-red-600 hover:from-orange-700 hover:to-red-700 disabled:from-gray-700 disabled:to-gray-800 text-white text-sm font-semibold transition-all duration-300 disabled:cursor-not-allowed"
                    >
                      📄 Export PDF
                    </button>
                  </div>
                </div>
              </div>

              {/* Suggestions panel */}
              <div ref={suggestionsRef} className="flex flex-col">
                <div className={`glass-card rounded-3xl p-6 flex-1 flex flex-col shadow-2xl ${
                  isDarkTheme ? 'glass-card-dark' : 'glass-card-light'
                }`}>
                  <div className="flex items-center justify-between mb-4">
                    <h2 className="text-lg font-semibold flex items-center gap-2">
                      <span className="text-2xl">💡</span>
                      <span>Suggestions</span>
                    </h2>
                    {correctedText && corrections.length === 0 && (
                      <div className="flex items-center gap-2 px-3 py-1 rounded-full bg-gradient-to-r from-green-500/20 to-emerald-500/20 border border-green-500/50">
                        <span className="text-sm font-medium">✓ Perfect!</span>
                      </div>
                    )}
                  </div>

                  <div className="flex-1 overflow-y-auto pr-2 space-y-3 custom-scrollbar">
                    {corrections.length > 0 ? (
                      corrections.map((correction, index) => (
                        <div
                          key={index}
                          data-correction-id={index}
                          className={`correction-card glass-card-inner rounded-2xl p-4 border hover:border-white/30 transition-all duration-300 cursor-pointer ${
                            isDarkTheme 
                              ? 'border-white/10' 
                              : 'border-gray-200'
                          }`}
                          onClick={() => setSelectedCorrectionIndex(selectedCorrectionIndex === index ? null : index)}
                        >
                          <div className="flex items-start gap-3">
                            <div className={`w-10 h-10 rounded-xl bg-gradient-to-br ${getTypeColor(correction.type)} flex items-center justify-center text-xl flex-shrink-0 shadow-lg`}>
                              {getTypeIcon(correction.type)}
                            </div>
                            
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 mb-2">
                                <span className="text-xs font-semibold text-gray-400 uppercase tracking-wider">
                                  {correction.type}
                                </span>
                              </div>

                              <div className="space-y-2 mb-3">
                                <div className="flex items-center gap-2">
                                  <span className="text-xs text-gray-500">From:</span>
                                  <span className="text-sm text-red-400 line-through">{correction.original_word}</span>
                                </div>
                                <div className="flex items-center gap-2">
                                  <span className="text-xs text-gray-500">To:</span>
                                  <span className="text-sm text-green-400 font-semibold">{correction.suggested_word}</span>
                                </div>
                              </div>

                              {selectedCorrectionIndex === index && (
                                <div className={`mb-3 p-3 rounded-xl border ${
                                  isDarkTheme 
                                    ? 'bg-slate-900/50 border-white/5' 
                                    : 'bg-gray-50 border-gray-200'
                                }`}>
                                  <p className="text-xs text-gray-300 leading-relaxed">{correction.explanation}</p>
                                </div>
                              )}

                              <div className="flex gap-2">
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    acceptCorrection(correction, index);
                                    addNotification(`Correction applied: "${correction.original_word}" → "${correction.suggested_word}"`, 'success');
                                  }}
                                  className="flex-1 py-2 px-3 rounded-xl bg-gradient-to-r from-green-600 to-emerald-600 hover:from-green-700 hover:to-emerald-700 text-white text-xs font-semibold shadow-lg transform hover:scale-105 active:scale-95 transition-all duration-200"
                                >
                                  ✓ Accept
                                </button>
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    dismissCorrection(index);
                                    addNotification('Correction dismissed', 'info');
                                  }}
                                  className={`flex-1 py-2 px-3 rounded-xl text-white text-xs font-semibold transform hover:scale-105 active:scale-95 transition-all duration-200 ${
                                    isDarkTheme 
                                      ? 'bg-slate-700/50 hover:bg-slate-600/50' 
                                      : 'bg-gray-300 hover:bg-gray-400 text-gray-700'
                                  }`}
                                >
                                  ✕ Dismiss
                                </button>
                              </div>
                            </div>
                          </div>
                        </div>
                      ))
                    ) : (
                      <div className="flex items-center justify-center h-full">
                        <div className="text-center py-12">
                          <div className="text-6xl mb-4 opacity-50">
                            {correctedText ? '🎉' : '👋'}
                          </div>
                          <p className="text-gray-400">
                            {correctedText 
                              ? 'Great job! No issues found.' 
                              : 'Your suggestions will appear here'}
                          </p>
                        </div>
                      </div>
                    )}
                  </div>

                  {correctedText && (
                    <div className="mt-4 pt-4 border-t border-white/10">
                      <button
                        onClick={() => {
                          navigator.clipboard.writeText(correctedText);
                          const btn = document.getElementById('copy-btn');
                          if (btn) {
                            btn.textContent = '✓ Copied!';
                            setTimeout(() => {
                              btn.textContent = '📋 Copy Corrected Text';
                            }, 2000);
                          }
                          addNotification('Corrected text copied to clipboard!', 'success');
                        }}
                        id="copy-btn"
                        className="w-full py-3 rounded-xl bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-700 hover:to-blue-700 text-white font-semibold shadow-lg transform hover:scale-[1.02] active:scale-[0.98] transition-all duration-200"
                      >
                        📋 Copy Corrected Text
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </main>
      </div>

      {/* Share Modal */}
      {showShareModal && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50">
          <div className={`max-w-md w-full mx-4 rounded-3xl p-6 shadow-2xl ${
            isDarkTheme 
              ? 'bg-slate-900 border border-white/10' 
              : 'bg-white border border-gray-200'
          }`}>
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold flex items-center gap-2">
                <span className="text-2xl">🔗</span>
                <span>Share Your Work</span>
              </h3>
              <button
                onClick={() => {
                  setShowShareModal(false);
                  addNotification('Share modal closed', 'info');
                }}
                className="text-gray-400 hover:text-gray-300"
              >
                ✕
              </button>
            </div>
            
            <div className="space-y-4">
              <p className="text-sm text-gray-400">
                Your work has been shared! The link has been copied to your clipboard.
              </p>
              
              <div className={`p-3 rounded-xl border ${
                isDarkTheme 
                  ? 'bg-slate-800 border-white/10' 
                  : 'bg-gray-50 border-gray-200'
              }`}>
                <p className="text-xs text-gray-400 mb-2">Share URL:</p>
                <p className="text-sm text-gray-300 break-all">{shareUrl}</p>
              </div>
              
              <div className="flex gap-2">
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(shareUrl);
                    // Show success message
                    const btn = document.getElementById('copy-again-btn');
                    if (btn) {
                      btn.textContent = '✓ Copied!';
                      setTimeout(() => {
                        btn.textContent = '📋 Copy Again';
                      }, 2000);
                    }
                    addNotification('Share link copied to clipboard!', 'success');
                  }}
                  id="copy-again-btn"
                  className="flex-1 py-2 px-4 rounded-xl bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-700 hover:to-blue-700 text-white text-sm font-semibold transition-all duration-200"
                >
                  📋 Copy Again
                </button>
                <button
                  onClick={() => {
                    setShowShareModal(false);
                    addNotification('Share modal closed', 'info');
                  }}
                  className="flex-1 py-2 px-4 rounded-xl bg-gray-600 hover:bg-gray-700 text-white text-sm font-semibold transition-all duration-200"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Notifications */}
      <div className="fixed top-4 right-4 z-50 space-y-2">
        {notifications.map((notification) => (
          <div
            key={notification.id}
            className={`animate-slide-in-right p-4 rounded-xl shadow-lg backdrop-blur-sm border max-w-sm ${
              notification.type === 'success' 
                ? 'bg-green-500/20 border-green-500/50 text-green-100' 
                : notification.type === 'error'
                ? 'bg-red-500/20 border-red-500/50 text-red-100'
                : 'bg-blue-500/20 border-blue-500/50 text-blue-100'
            }`}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-lg">
                  {notification.type === 'success' ? '✅' : notification.type === 'error' ? '❌' : 'ℹ️'}
                </span>
                <p className="text-sm font-medium">{notification.message}</p>
              </div>
              <button
                onClick={() => {
                  removeNotification(notification.id);
                  addNotification('Notification dismissed', 'info');
                }}
                className="text-gray-400 hover:text-gray-200 ml-2"
              >
                ✕
              </button>
            </div>
          </div>
        ))}
      </div>

      <style jsx global>{`
        .glass-card-dark {
          background: rgba(255, 255, 255, 0.05);
          backdrop-filter: blur(20px);
          border: 1px solid rgba(255, 255, 255, 0.1);
        }

        .glass-card-light {
          background: rgba(255, 255, 255, 0.8);
          backdrop-filter: blur(20px);
          border: 1px solid rgba(0, 0, 0, 0.1);
        }

        .glass-card-inner {
          background: rgba(255, 255, 255, 0.03);
          backdrop-filter: blur(10px);
        }

        .particles-container .particle {
          position: absolute;
          width: 4px;
          height: 4px;
          background: rgba(255, 255, 255, 0.3);
          border-radius: 50%;
          animation: float 15s infinite ease-in-out;
        }

        @keyframes float {
          0%, 100% {
            transform: translateY(0) translateX(0);
            opacity: 0;
          }
          10% {
            opacity: 1;
          }
          90% {
            opacity: 1;
          }
          100% {
            transform: translateY(-100vh) translateX(50px);
            opacity: 0;
          }
        }

        .animate-pulse-slow {
          animation: pulse 4s cubic-bezier(0.4, 0, 0.6, 1) infinite;
        }

        .animation-delay-2000 {
          animation-delay: 2s;
        }

        .custom-scrollbar::-webkit-scrollbar {
          width: 6px;
        }

        .custom-scrollbar::-webkit-scrollbar-track {
          background: rgba(255, 255, 255, 0.05);
          border-radius: 10px;
        }

        .custom-scrollbar::-webkit-scrollbar-thumb {
          background: rgba(255, 255, 255, 0.2);
          border-radius: 10px;
        }

        .custom-scrollbar::-webkit-scrollbar-thumb:hover {
          background: rgba(255, 255, 255, 0.3);
        }

        /* Enhanced animations */
        @keyframes slideInUp {
          from {
            transform: translateY(30px);
            opacity: 0;
          }
          to {
            transform: translateY(0);
            opacity: 1;
          }
        }

        @keyframes slideInDown {
          from {
            transform: translateY(-30px);
            opacity: 0;
          }
          to {
            transform: translateY(0);
            opacity: 1;
          }
        }

        @keyframes slideInLeft {
          from {
            transform: translateX(-30px);
            opacity: 0;
          }
          to {
            transform: translateX(0);
            opacity: 1;
          }
        }

        @keyframes slideInRight {
          from {
            transform: translateX(30px);
            opacity: 0;
          }
          to {
            transform: translateX(0);
            opacity: 1;
          }
        }

        @keyframes fadeInScale {
          from {
            transform: scale(0.9);
            opacity: 0;
          }
          to {
            transform: scale(1);
            opacity: 1;
          }
        }

        @keyframes shimmer {
          0% {
            background-position: -200% 0;
          }
          100% {
            background-position: 200% 0;
          }
        }

        .animate-slide-in-up {
          animation: slideInUp 0.6s ease-out;
        }

        .animate-slide-in-down {
          animation: slideInDown 0.6s ease-out;
        }

        .animate-slide-in-left {
          animation: slideInLeft 0.6s ease-out;
        }

        .animate-slide-in-right {
          animation: slideInRight 0.6s ease-out;
        }

        .animate-fade-in-scale {
          animation: fadeInScale 0.4s ease-out;
        }

        .shimmer {
          background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.1), transparent);
          background-size: 200% 100%;
          animation: shimmer 2s infinite;
        }

        /* Glassmorphism effects */
        .glass-effect {
          background: rgba(255, 255, 255, 0.1);
          backdrop-filter: blur(10px);
          border: 1px solid rgba(255, 255, 255, 0.2);
        }

        .glass-effect-dark {
          background: rgba(0, 0, 0, 0.1);
          backdrop-filter: blur(10px);
          border: 1px solid rgba(255, 255, 255, 0.1);
        }

        /* Gradient text animation */
        .gradient-text {
          background: linear-gradient(45deg, #667eea, #764ba2, #f093fb, #f5576c);
          background-size: 300% 300%;
          -webkit-background-clip: text;
          -webkit-text-fill-color: transparent;
          animation: gradientShift 3s ease infinite;
        }

        @keyframes gradientShift {
          0% { background-position: 0% 50%; }
          50% { background-position: 100% 50%; }
          100% { background-position: 0% 50%; }
        }

        /* Hover effects */
        .hover-lift {
          transition: transform 0.3s ease, box-shadow 0.3s ease;
        }

        .hover-lift:hover {
          transform: translateY(-2px);
          box-shadow: 0 10px 25px rgba(0, 0, 0, 0.2);
        }

        /* Loading spinner */
        .spinner {
          border: 2px solid rgba(255, 255, 255, 0.1);
          border-left: 2px solid #667eea;
          border-radius: 50%;
          width: 20px;
          height: 20px;
          animation: spin 1s linear infinite;
        }

        @keyframes spin {
          0% { transform: rotate(0deg); }
          100% { transform: rotate(360deg); }
        }
      `}</style>
    </div>
  );
}

