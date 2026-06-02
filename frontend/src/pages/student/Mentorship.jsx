import React, { useEffect, useState } from 'react';
import { mentorshipAPI } from '../../utils/api';
import socketService from '../../utils/socket';
import useAuthStore from '../../store/authStore';
import useMLRecommendations from '../../hooks/useMLRecommendations';

const Mentorship = () => {
  const { token } = useAuthStore();
  const [programs, setPrograms] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [skillSuggestions, setSkillSuggestions] = useState([]);
  const [showRequestModal, setShowRequestModal] = useState(false);
  const [selectedProgram, setSelectedProgram] = useState(null);
  const [requestMessage, setRequestMessage] = useState('');
  const {
    recommendations,
    loading: recommendationsLoading,
    error: recommendationsError,
    needsProfile,
    refetch: refreshRecommendations,
  } = useMLRecommendations(searchTerm);

  useEffect(() => {
    loadPrograms();
  }, [searchTerm]);

  useEffect(() => {
    loadSkillSuggestions();
  }, []);

  useEffect(() => {
    if (token) {
      socketService.connect(token);
      const refresh = () => loadPrograms();
      socketService.onEntityCreated('mentorship-programs', refresh);
      socketService.onEntityUpdated('mentorship-programs', refresh);
      socketService.onEntityDeleted('mentorship-programs', refresh);
      return () => {
        socketService.removeListener('mentorship-programs:created');
        socketService.removeListener('mentorship-programs:updated');
        socketService.removeListener('mentorship-programs:deleted');
      };
    }
  }, [token]);

  const loadPrograms = async () => {
    try {
      setLoading(true);
      setError(null);
      const params = searchTerm ? { search: searchTerm } : {};
      const response = await mentorshipAPI.getAllPrograms(params);
      setPrograms(response.data?.programs || []);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load mentorship programs');
      console.error('Load programs error:', err);
    } finally {
      setLoading(false);
    }
  };

  const loadSkillSuggestions = async () => {
    try {
      const response = await mentorshipAPI.getAvailableMentors({ limit: 120 });
      const mentors = Array.isArray(response.data?.mentors) ? response.data.mentors : [];
      const skillCount = new Map();

      mentors.forEach((mentor) => {
        const expertise = Array.isArray(mentor.expertise)
          ? mentor.expertise
          : String(mentor.expertise || '')
              .split(/[;,]/g)
              .map((s) => s.trim())
              .filter(Boolean);

        expertise.forEach((skill) => {
          const normalized = skill.trim().toLowerCase();
          if (!normalized) return;
          skillCount.set(normalized, (skillCount.get(normalized) || 0) + 1);
        });
      });

      const topSkills = [...skillCount.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 12)
        .map(([skill]) => skill)
        .map((skill) => skill.replace(/\b\w/g, (c) => c.toUpperCase()));

      setSkillSuggestions(topSkills);
    } catch {
      setSkillSuggestions([]);
    }
  };

  const handleRequestMentorship = (program) => {
    setSelectedProgram(program);
    setRequestMessage('');
    setShowRequestModal(true);
  };

  const submitRequest = async () => {
    if (!selectedProgram) return;
    
    try {
      setLoading(true);
      await mentorshipAPI.requestMentorship(selectedProgram._id, requestMessage || 'I would like to request mentorship');
      alert('Mentorship request sent successfully!');
      setShowRequestModal(false);
      setSelectedProgram(null);
      setRequestMessage('');
      await loadPrograms();
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to send request');
    } finally {
      setLoading(false);
    }
  };

  const hasRequested = (program) => {
    if (!program.requests) return false;
    const userId = useAuthStore.getState().user?._id || useAuthStore.getState().user?.id;
    return program.requests.some(r => 
      r.mentee?._id === userId || 
      (typeof r.mentee === 'object' && r.mentee?._id === userId) ||
      r.email === useAuthStore.getState().user?.email
    );
  };

  const isMentee = (program) => {
    if (!program.mentees) return false;
    const userId = useAuthStore.getState().user?._id || useAuthStore.getState().user?.id;
    return program.mentees.some(m => 
      m.mentee?._id === userId ||
      (typeof m.mentee === 'object' && m.mentee?._id === userId) ||
      m.email === useAuthStore.getState().user?.email
    );
  };

  const formatDate = (date) => {
    if (!date) return 'N/A';
    return new Date(date).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    });
  };

  return (
    <div className="min-h-screen bg-gray-50 p-6 pt-24">
      <div className="max-w-7xl mx-auto">
        <div className="mb-8">
          <h1 className="text-3xl font-bold text-gray-900">Mentorship</h1>
          <p className="text-gray-600 mt-2">Connect with alumni mentors and grow your career</p>
        </div>

        {/* Search */}
        <div className="mb-6">
          <input
            type="text"
            placeholder="Search mentorship programs..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full border border-gray-300 rounded-md px-4 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          {skillSuggestions.length > 0 && (
            <div className="mt-3">
              <div className="flex items-center justify-between mb-2">
                <p className="text-sm text-gray-600">Popular skills</p>
                {searchTerm && (
                  <button
                    type="button"
                    onClick={() => setSearchTerm('')}
                    className="text-xs text-blue-600 hover:text-blue-800"
                  >
                    Clear
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {skillSuggestions.map((skill) => (
                  <button
                    key={skill}
                    type="button"
                    onClick={() => setSearchTerm(skill)}
                    className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                      searchTerm.toLowerCase() === skill.toLowerCase()
                        ? 'bg-blue-600 border-blue-600 text-white'
                        : 'bg-white border-gray-300 text-gray-700 hover:bg-gray-100'
                    }`}
                  >
                    {skill}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {error && (
          <div className="mb-4 p-3 bg-red-50 border border-red-200 text-red-700 rounded">{error}</div>
        )}

        {/* AI Recommended Mentors */}
        <div className="mb-10">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-xl font-semibold text-gray-900">AI Recommended Mentors</h2>
            <button
              onClick={refreshRecommendations}
              disabled={recommendationsLoading}
              className="px-3 py-1.5 text-sm border border-gray-300 rounded-md text-gray-700 hover:bg-gray-100 disabled:opacity-60"
            >
              {recommendationsLoading ? 'Refreshing...' : 'Refresh'}
            </button>
          </div>

          {needsProfile && (
            <div className="mb-3 p-3 bg-amber-50 border border-amber-200 text-amber-800 rounded">
              Complete your major/career goal (or enter a skill in search) to get personalized AI recommendations.
            </div>
          )}
          {recommendationsError && (
            <div className="mb-3 p-3 bg-red-50 border border-red-200 text-red-700 rounded">
              {recommendationsError}
            </div>
          )}

          {recommendationsLoading ? (
            <div className="bg-white rounded-lg shadow p-6 text-gray-500">Loading recommendations...</div>
          ) : recommendations.length === 0 ? (
            <div className="bg-white rounded-lg shadow p-6 text-gray-500">
              No recommendations yet. Try searching by a skill.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {recommendations.map((mentor, index) => (
                <div key={`${mentor.mentorId || mentor.name}-${index}`} className="bg-white rounded-lg shadow p-5">
                  <h3 className="text-lg font-semibold text-gray-900">{mentor.name || 'Mentor'}</h3>
                  {mentor.expertise && (
                    <p className="text-sm text-gray-700 mt-1">
                      <span className="font-medium">Expertise:</span> {mentor.expertise}
                    </p>
                  )}
                  {(mentor.industry || mentor.company) && (
                    <p className="text-sm text-gray-600 mt-1">
                      {[mentor.industry, mentor.company].filter(Boolean).join(' at ')}
                    </p>
                  )}
                  {mentor.matchScore !== null && mentor.matchScore !== undefined && (
                    <div className="mt-3 inline-flex px-2.5 py-1 rounded-full bg-green-100 text-green-800 text-xs font-semibold">
                      Match: {mentor.matchScore}%
                    </div>
                  )}
                  {Array.isArray(mentor.matchedSkills) && mentor.matchedSkills.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {mentor.matchedSkills.map((skillTag) => (
                        <span
                          key={`${mentor.mentorId || mentor.name}-${skillTag}`}
                          className="inline-flex px-2 py-1 rounded-full bg-blue-100 text-blue-800 text-xs font-medium"
                        >
                          {skillTag}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Available Mentorships */}
        <div>
          <h2 className="text-xl font-semibold text-gray-900 mb-4">Available Mentorships</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {loading ? (
              <div className="col-span-full text-center text-gray-500">Loading programs...</div>
            ) : programs.length === 0 ? (
              <div className="col-span-full text-center text-gray-500 bg-white rounded-lg shadow p-8">
                <p className="text-lg">No mentorship programs available</p>
                {searchTerm && (
                  <p className="mt-2 text-sm">Try adjusting your search</p>
                )}
              </div>
            ) : (
              programs.map((program) => {
                const alreadyRequested = hasRequested(program);
                const alreadyMentee = isMentee(program);
                const isFull = (program.mentees?.length || 0) >= (program.maxMentees || 10);

                return (
                  <div key={program._id} className="bg-white rounded-lg shadow p-6 hover:shadow-lg transition-shadow">
                    <div className="flex justify-between items-start mb-3">
                      <div className="flex-1">
                        <h3 className="text-lg font-semibold text-gray-900 mb-1">{program.title}</h3>
                        <p className="text-sm text-gray-600 mb-2">by {program.mentorName || 'Alumni'}</p>
                      </div>
                      {alreadyMentee && (
                        <span className="inline-flex px-2 py-1 text-xs font-semibold rounded-full bg-green-100 text-green-800">
                          Member
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-gray-700 mb-4 line-clamp-3">{program.description}</p>
                    <div className="flex justify-between items-center mb-4 text-xs text-gray-500">
                      <span>Mentees: {program.mentees?.length || 0}/{program.maxMentees || 10}</span>
                      <span>Created: {formatDate(program.createdAt)}</span>
                    </div>
                    <button
                      onClick={() => handleRequestMentorship(program)}
                      disabled={alreadyRequested || alreadyMentee || isFull || loading}
                      className={`w-full py-2 px-4 rounded-lg transition-colors text-sm font-medium ${
                        alreadyMentee
                          ? 'bg-gray-300 text-gray-500 cursor-not-allowed'
                          : alreadyRequested
                          ? 'bg-yellow-100 text-yellow-800 cursor-not-allowed'
                          : isFull
                          ? 'bg-gray-300 text-gray-500 cursor-not-allowed'
                          : 'bg-blue-600 text-white hover:bg-blue-700'
                      }`}
                    >
                      {alreadyMentee
                        ? 'Already a Mentee'
                        : alreadyRequested
                        ? 'Request Pending'
                        : isFull
                        ? 'Program Full'
                        : 'Request Mentorship'}
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Request Modal */}
        {showRequestModal && selectedProgram && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
            <div className="bg-white rounded-lg shadow-xl max-w-md w-full">
              <div className="p-6">
                <h2 className="text-2xl font-bold text-gray-900 mb-4">
                  Request Mentorship
                </h2>
                <p className="text-gray-600 mb-4">
                  Request to join <strong>"{selectedProgram.title}"</strong> by {selectedProgram.mentorName}
                </p>
                <div className="mb-4">
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Message (Optional)
                  </label>
                  <textarea
                    rows={4}
                    value={requestMessage}
                    onChange={(e) => setRequestMessage(e.target.value)}
                    placeholder="Tell your mentor why you'd like their mentorship..."
                    className="w-full border border-gray-300 rounded-md px-4 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div className="flex justify-end space-x-3">
                  <button
                    onClick={() => {
                      setShowRequestModal(false);
                      setSelectedProgram(null);
                      setRequestMessage('');
                    }}
                    className="px-4 py-2 border border-gray-300 rounded-md text-gray-700 hover:bg-gray-50"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={submitRequest}
                    disabled={loading}
                    className="px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-50"
                  >
                    {loading ? 'Sending...' : 'Send Request'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default Mentorship;
