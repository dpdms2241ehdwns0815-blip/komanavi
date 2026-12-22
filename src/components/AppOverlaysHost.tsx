'use client';

import dynamic from 'next/dynamic';
import type { Dispatch, SetStateAction } from 'react';
import { ScheduleNoticeApplyModal } from '@/components/ScheduleNoticeApplyModal';
import { GuestEntryPopup } from '@/components/GuestEntryPopup';
import { AuthGateSheet, GuestMigrationConflictModal, GuestTurnstileHost } from '@/components/AuthGateSheet';
import { InitialSetupModal } from '@/components/InitialSetupModal';
import { AcJpUpgradeModal } from '@/components/AcJpUpgradeModal';
import { ForegroundPushBanner } from '@/components/ForegroundPushBanner';
import { SkeletonLoader } from '@/components/SkeletonLoader';
import type { GuestEntryPopupVariant } from '@/components/GuestEntryPopup';
import { FIRST_RELEASE_FEATURE_FLAGS, isAdsEnabled } from '@/config/appMode';
import { GUEST_TUTORIAL_STEP_META, INTERACTIVE_TUTORIAL_STEP_META } from '@/data/tutorialStepMeta';
import { closeAllOverlays } from '@/lib/overlayNavigation';
import { TIMETABLE_OCR_IMPORTED_EVENT } from '@/lib/underlayReveal';
import { saveGuestSessionState } from '@/lib/guestSession';
import {
  initializeNativeAdMob,
  markIosAttPrompted,
  requestIosAttAndInitAdMob,
} from '@/lib/admobService';

const TutorialOverlay = dynamic(() => import('@/components/TutorialOverlay').then((m) => m.TutorialOverlay), { ssr: false });
const TutorialCompleteBanner = dynamic(() => import('@/components/TutorialOverlay').then((m) => m.TutorialCompleteBanner), { ssr: false });
const TutorialLiveCoachHud = dynamic(() => import('@/components/TutorialOverlay').then((m) => m.TutorialLiveCoachHud), { ssr: false });
const CourseSearchSheet = dynamic(() => import('@/components/CourseSearchSheet').then((m) => m.CourseSearchSheet), { ssr: false });
const TimetableImportModal = dynamic(() => import('@/components/TimetableImportModal').then((m) => m.TimetableImportModal), { ssr: false });
const MyPageOverlay = dynamic(() => import('@/components/MyPageOverlay').then((m) => m.MyPageOverlay), { ssr: false });
const RankSheet = dynamic(() => import('@/components/MyPageOverlay').then((m) => m.RankSheet), { ssr: false });
const AttConsentModal = dynamic(() => import('@/components/AttConsentModal').then((m) => m.AttConsentModal), { ssr: false });
const LegalCenterModal = dynamic(() => import('@/components/LegalCenterModal').then((m) => m.LegalCenterModal), { ssr: false });
const NotificationInboxModal = dynamic(() => import('@/components/NotificationInboxModal').then((m) => m.NotificationInboxModal), { ssr: false });

type GuestEntryPopupState = { open: boolean; variant: GuestEntryPopupVariant; initialSubStep: 'prompt' | 'uni_picker' };
type AppOverlaysHostProps = Record<string, any> & {
  tutorialCompletedSteps: string[];
  setTutorialCompletedSteps: Dispatch<SetStateAction<string[]>>;
  setGuestEntryPopup: Dispatch<SetStateAction<GuestEntryPopupState>>;
};

export function AppOverlaysHost(props: AppOverlaysHostProps) {
  const { tutorialLiveActive, tutorialLiveStepIdx, activeChapter, tutorialCompletedSteps, doodleIdx, customPhotoUrl, isGuest, clearPendingRecovery, tutorialStepRef, setTutorialLiveStepIdx, switchChapter, recoverStepContext, setTutorialCompletedSteps, endTutorialTour, tutorialCompleteBanner, setTutorialCompleteBanner, courseSearchOpen, uni, faculty, activePlan, requireAuthGate, courseSearchQuery, courseSearchTargetCode, courseSearchTargetProfessor, courseCatalog, catalogAvailability, byokAiProvider, byokGeminiKey, sessionUserId, email, isAdminUser, isMasterEmail, showToast, setCourseSearchOpen, setCourseSearchTargetCode, setCourseSearchTargetProfessor, setFocusMyPageSection, setShowMyPage, handleAddSingleCourse, setSearchTriggeredImportOpen, handleAddCourseReview, handleDeleteCourseReview, handleUpdateCourseTips, setLegalCenterState, searchTriggeredImportOpen, year, assignedCampus, plans, setCourseSearchQuery, handleReplaceActivePlanCourses, acJpUpgradeModalOpen, acJpUpgradeReason, setAcJpUpgradeModalOpen, setAcJpUpgradeReason, setEmail, setVerificationTier, setProvisionalStatus, setAcJpUpgradeDeadline, syncFromSupabase, showMyPage, guestAdmissionYear, handleChangeGuestProfileMeta, handleRequestRegisterFromGuest, verificationTier, provisionalStatus, provisionalReadOnly, openAcJpUpgradeModal, handleAdminChangeUni, nickname, exp, peerDriftPts, accountRoleMode, saveByokProvider, sharingDisplay, permPush, permStorage, permClipboard, permCamera, permMicrophone, permCalendar, firstPeriodReminder, academicNoticePush, conveniencePushPrefs, syncStatusLabel, remoteSynced, blockedAuthors, handleCloseMyPage, handleOpenRankSheet, handleToggleAccountRoleMode, saveByokApiKey, rollRandomDoodle, handleSelectDoodle, handleUploadProfilePhoto, handleRemoveProfilePhoto, handleSaveNickname, focusMyPageSection, handleClearMyPageFocusSection, handleChangeFaculty, handleChangeYear, selectedCampus, campusData, mapRadiusMeters, sharingPending, handleToggleLocationSharing, changeSharing, handleTogglePush, handleToggleStorage, handleToggleClipboard, handleToggleCamera, handleToggleMicrophone, handleToggleCalendar, handleToggleFirstPeriodReminder, handleToggleAcademicNoticePush, handleToggleConveniencePushKind, aiLiveSimEnabled, handleToggleAiLiveSim, handleOpenLegalCenter, pendingSyncCount, handleExportBackup, handleImportBackup, handleClearBlockedAuthors, handleLogout, handleDeleteAccount, requestTutorialIntro, handleQrFriendAdded, showRankSheet, lastRankDelta, setShowRankSheet, showAttModal, setShowAttModal, showTutorial, suppressTutorialLockPopupRef, setShowTutorial, tourSnapshot, tutorialLiveRef, setTutorialLiveActive, setTutorialSeen, isGuestRef, maybeOpenPostTutorialGuestPopup, maybeOpenInitialSetup, showNotificationInbox, visibleNotifications, handleNotificationGroupInviteAccepted, handleMarkAllNotificationsRead, handleDeleteNotificationItem, handleClearAllNotifications, handleSelectNotificationItem, handleCloseNotificationInbox, legalCenterState, handleSubmitTakedownReport, scheduleNoticeDraft, setScheduleNoticeDraft, handleApplyScheduleNoticePayload, guestEntryPopup, setGuestEntryPopup, handleChooseAuthFromGuest, handleEnterGuest, handleContinueGuest, showInitialSetup, favoriteStations, favoriteLines, explicitCampusOverrideRef, setSelectedCampus, setFaculty, setYear, handleToggleFavoriteStation, handleToggleFavoriteLine, handleAddCustomTransitFavorite, handleReplaceTransitFavorites, setFirstPeriodReminder, setAcademicNoticePush, handleCompleteInitialSetup, authGate, setAuthGate, openAuthFromGuest, migrationConflict, chooseServerTimetable, chooseAddGuestAsSeparatePlan, foregroundPushBanner, setForegroundPushBanner, applyPushNavigation, splashPhase } = props;
  const { open, variant, initialSubStep } = guestEntryPopup;
  const { title, reasonText } = authGate;
  const { onboarded } = props;
  return (
    <>
      {onboarded && (
        <>
          {tutorialLiveActive && (
            <TutorialLiveCoachHud
              stepIdx={tutorialLiveStepIdx}
              chapterIdx={activeChapter}
              completedIds={tutorialCompletedSteps}
              doodleIdx={doodleIdx}
              customPhotoUrl={customPhotoUrl}
              isGuest={isGuest}
              onPrev={() => {
                clearPendingRecovery();
                const metaList = isGuest ? GUEST_TUTORIAL_STEP_META : INTERACTIVE_TUTORIAL_STEP_META;
                const prevIdx = Math.max(0, tutorialLiveStepIdx - 1);
                const targetStep = metaList[prevIdx];
                const targetChap = targetStep?.chapterIdx ?? 0;
                const chapterChanged = targetChap !== activeChapter;
                tutorialStepRef.current = prevIdx;
                setTutorialLiveStepIdx(prevIdx);
                closeAllOverlays({ excludeTags: ['tutorial-hud'] });
                switchChapter(targetChap, 360);
                if (targetStep?.needsRecovery && typeof window !== 'undefined') {
                  recoverStepContext(targetStep.id, { delayMs: chapterChanged ? 380 : 0 });
                }
              }}
              onMarkStepCompleted={(stepId) => {
                setTutorialCompletedSteps((prev) => (prev.includes(stepId) ? prev : [...prev, stepId]));
              }}
              onRecoverStepContext={(stepId, targetId) => {
                if (stepId === 'course_search' && targetId === 'tutorial-course-card') {
                  setCourseSearchOpen(true);
                  return;
                }
                recoverStepContext(stepId, { targetId });
              }}
              onCompleteStepAndNext={() => {
                clearPendingRecovery();
                const metaList = isGuest ? GUEST_TUTORIAL_STEP_META : INTERACTIVE_TUTORIAL_STEP_META;
                const curStep = metaList[tutorialLiveStepIdx];
                if (curStep && !tutorialCompletedSteps.includes(curStep.id)) {
                  setTutorialCompletedSteps((prev) => [...prev, curStep.id]);
                }
                const nextIdx = tutorialLiveStepIdx + 1;
                if (nextIdx >= metaList.length) {
                  endTutorialTour(true);
                } else {
                  const nextStep = metaList[nextIdx];
                  const shouldKeepOverlay =
                    Boolean(curStep?.keepOverlayOnAdvance) &&
                    nextStep?.chapterIdx === curStep?.chapterIdx;
                  if (!shouldKeepOverlay) {
                    closeAllOverlays({ excludeTags: ['tutorial-hud'] });
                  }
                  tutorialStepRef.current = nextIdx;
                  setTutorialLiveStepIdx(nextIdx);
                  if (nextStep) {
                    const chapterChanged = nextStep.chapterIdx !== activeChapter;
                    switchChapter(nextStep.chapterIdx, 360);
                    if (!shouldKeepOverlay && nextStep.needsRecovery && typeof window !== 'undefined') {
                      recoverStepContext(nextStep.id, { delayMs: chapterChanged ? 380 : 0 });
                    }
                  }
                }
              }}
              onSkip={() => endTutorialTour(false)}
            />
          )}

          {tutorialCompleteBanner && (
            <TutorialCompleteBanner
              doodleIdx={doodleIdx}
              customPhotoUrl={customPhotoUrl}
              totalSteps={isGuest ? GUEST_TUTORIAL_STEP_META.length : INTERACTIVE_TUTORIAL_STEP_META.length}
              onClose={() => setTutorialCompleteBanner(false)}
            />
          )}
        </>
      )}

      {courseSearchOpen && (
        <CourseSearchSheet
          uni={uni}
          userFaculty={faculty}
          activePlan={activePlan}
          isGuest={isGuest}
          onRequireAuthGate={requireAuthGate}
          initialQuery={courseSearchQuery}
          initialCourseCode={courseSearchTargetCode}
          initialProfessorName={courseSearchTargetProfessor}
          catalog={courseCatalog}
          r2CatalogUnavailable={catalogAvailability?.university === uni && !catalogAvailability.hasR2Catalog}
          byokAiProvider={byokAiProvider}
          byokApiKey={byokGeminiKey}
          currentUserId={sessionUserId}
          userEmail={email}
          isAdminUser={isAdminUser}
          isMasterUser={Boolean(isMasterEmail)}
          onToast={showToast}
          onClose={() => {
            setCourseSearchOpen(false);
            setCourseSearchTargetCode(null);
            setCourseSearchTargetProfessor(null);
          }}
          onNavigateToAiSettings={() => {
            setCourseSearchOpen(false);
            setCourseSearchTargetCode(null);
            setCourseSearchTargetProfessor(null);
            setFocusMyPageSection('byok');
            setShowMyPage(true);
          }}
          onAddToTimetable={handleAddSingleCourse}
          onOpenTimetableImport={() => {
            setCourseSearchOpen(false);
            setSearchTriggeredImportOpen(true);
          }}
          onAddCourseReview={handleAddCourseReview}
          onDeleteCourseReview={handleDeleteCourseReview}
          onUpdateCourseTips={handleUpdateCourseTips}
          onOpenLegalReport={(target) => setLegalCenterState({ tab: 'copyright', reportTarget: target })}
        />
      )}

      {searchTriggeredImportOpen && (
        <TimetableImportModal
          uni={uni}
          faculty={faculty}
          year={year}
          preferredCampus={assignedCampus}
          activePlan={activePlan}
          byokAiProvider={byokAiProvider}
          byokApiKey={byokGeminiKey}
          tutorialActive={tutorialLiveActive}
          courseCatalog={courseCatalog}
          existingCourseCount={(plans[activePlan] ?? []).length}
          onOpenCourseSearch={(q) => {
            setSearchTriggeredImportOpen(false);
            setCourseSearchQuery(q ?? '');
            setCourseSearchTargetCode(null);
            setCourseSearchOpen(true);
          }}
          onImportComplete={() => {
            if (activeChapter === 1 && typeof window !== 'undefined') {
              window.dispatchEvent(new Event(TIMETABLE_OCR_IMPORTED_EVENT));
            }
          }}
          onClose={() => setSearchTriggeredImportOpen(false)}
          onApplyCourses={async (imported, matchedCatalogItems) => {
            const saved = await handleReplaceActivePlanCourses(imported, matchedCatalogItems);
            if (saved) setSearchTriggeredImportOpen(false);
            return saved;
          }}
        />
      )}

      <AcJpUpgradeModal
        open={acJpUpgradeModalOpen}
        uni={uni}
        reasonHint={acJpUpgradeReason}
        onClose={() => {
          setAcJpUpgradeModalOpen(false);
          setAcJpUpgradeReason(null);
        }}
        onUpgraded={(verifiedEmail) => {
          setEmail(verifiedEmail);
          setVerificationTier('verified_student');
          setProvisionalStatus('approved');
          setAcJpUpgradeDeadline(null);
          showToast('大学メール（.ac.jp）の本認証が完了しました！');
          if (sessionUserId) {
            void syncFromSupabase(sessionUserId, uni);
          }
        }}
      />

      {showMyPage && (
        <MyPageOverlay
          uni={uni}
          email={email}
          isGuest={isGuest}
          guestAdmissionYear={guestAdmissionYear}
          onChangeGuestProfileMeta={handleChangeGuestProfileMeta}
          onRequestRegisterFromGuest={handleRequestRegisterFromGuest}
          isAdminUser={!isGuest && isAdminUser}
          verificationTier={isMasterEmail ? 'verified_student' : verificationTier}
          provisionalStatus={isMasterEmail ? 'approved' : provisionalStatus}
          provisionalReadOnly={isMasterEmail ? false : provisionalReadOnly}
          onOpenAcJpUpgrade={openAcJpUpgradeModal}
          onAdminChangeUni={!isGuest && isAdminUser ? handleAdminChangeUni : undefined}
          nickname={nickname}
          faculty={faculty}
          year={year}
          doodleIdx={doodleIdx}
          customPhotoUrl={customPhotoUrl}
          exp={exp}
          peerDriftPts={peerDriftPts}
          accountRoleMode={accountRoleMode}
          byokAiProvider={byokAiProvider}
          byokGeminiKey={byokGeminiKey}
          onChangeByokProvider={saveByokProvider}
          permLocation={sharingDisplay}
          permPush={permPush}
          permStorage={permStorage}
          permClipboard={permClipboard}
          permCamera={permCamera}
          permMicrophone={permMicrophone}
          permCalendar={permCalendar}
          firstPeriodReminder={firstPeriodReminder}
          academicNoticePush={academicNoticePush}
          conveniencePushPrefs={conveniencePushPrefs}
          syncStatusLabel={syncStatusLabel}
          isRemoteSynced={remoteSynced}
          blockedAuthorsCount={blockedAuthors.length}
          onClose={handleCloseMyPage}
          onOpenRank={handleOpenRankSheet}
          onToggleAccountRoleMode={handleToggleAccountRoleMode}
          onSaveByokGeminiKey={saveByokApiKey}
          onRollRandomDoodle={rollRandomDoodle}
          onSelectDoodle={handleSelectDoodle}
          onUploadPhoto={handleUploadProfilePhoto}
          onRemovePhoto={handleRemoveProfilePhoto}
          onSaveNickname={handleSaveNickname}
          focusSection={focusMyPageSection}
          onClearFocusSection={handleClearMyPageFocusSection}
          onChangeFaculty={handleChangeFaculty}
          onChangeYear={handleChangeYear}
          userId={sessionUserId || email || 'local-student'}
          campusName={selectedCampus}
          campusCenter={campusData[selectedCampus]?.center}
          radiusMeters={mapRadiusMeters}
          sharingDisplay={sharingDisplay}
          sharingPending={sharingPending}
          onToggleLocation={handleToggleLocationSharing}
          onSetLocationSharing={changeSharing}
          onRequireAuthGate={requireAuthGate}
          onTogglePush={handleTogglePush}
          onToggleStorage={handleToggleStorage}
          onToggleClipboard={handleToggleClipboard}
          onToggleCamera={handleToggleCamera}
          onToggleMicrophone={FIRST_RELEASE_FEATURE_FLAGS.enableVoiceFeatures ? handleToggleMicrophone : undefined}
          onToggleCalendar={handleToggleCalendar}
          onToggleFirstPeriodReminder={handleToggleFirstPeriodReminder}
          onToggleAcademicNoticePush={handleToggleAcademicNoticePush}
          onToggleConveniencePushKind={handleToggleConveniencePushKind}
          aiLiveSimEnabled={aiLiveSimEnabled}
          onToggleAiLiveSim={handleToggleAiLiveSim}
          onOpenLegalCenter={handleOpenLegalCenter}
          pendingSyncCount={pendingSyncCount}
          tutorialCompletedCount={
            new Set(
              tutorialCompletedSteps.filter((id) =>
                (isGuest ? GUEST_TUTORIAL_STEP_META : INTERACTIVE_TUTORIAL_STEP_META).some((step) => step.id === id)
              )
            ).size
          }
          tutorialTotalCount={(isGuest ? GUEST_TUTORIAL_STEP_META : INTERACTIVE_TUTORIAL_STEP_META).length}
          onExportBackup={handleExportBackup}
          onImportBackup={handleImportBackup}
          onClearBlockedAuthors={handleClearBlockedAuthors}
          onLogout={handleLogout}
          onDeleteAccount={handleDeleteAccount}
          onStartInteractiveTutorial={() => requestTutorialIntro('manual')}
          onReplayTutorial={() => requestTutorialIntro('manual')}
          onQrFriendAdded={handleQrFriendAdded}
        />
      )}

      {showRankSheet && (
        <RankSheet
          uni={uni}
          exp={exp}
          peerDriftPts={peerDriftPts}
          lastRankDelta={lastRankDelta}
          onClose={() => setShowRankSheet(false)}
        />
      )}
      {showAttModal && isAdsEnabled() && (
        <AttConsentModal
          onContinue={() => {
            setShowAttModal(false);
            void requestIosAttAndInitAdMob();
          }}
          onLater={() => {
            markIosAttPrompted();
            setShowAttModal(false);
            void initializeNativeAdMob();
          }}
        />
      )}

      {showTutorial && (
        <TutorialOverlay
          nickname={nickname}
          doodleIdx={doodleIdx}
          customPhotoUrl={customPhotoUrl}
          isGuest={isGuest}
          completedIds={tutorialCompletedSteps}
          onStartLiveTour={(startIdx = 0) => {
            suppressTutorialLockPopupRef.current = true;
            try {
              closeAllOverlays();
            } finally {
              suppressTutorialLockPopupRef.current = false;
            }
            setShowTutorial(false);
            const metaList = isGuest ? GUEST_TUTORIAL_STEP_META : INTERACTIVE_TUTORIAL_STEP_META;
            const safeStartIdx = Math.min(Math.max(startIdx, 0), Math.max(metaList.length - 1, 0));
            const targetStep = metaList[safeStartIdx];
            clearPendingRecovery();
            const targetChap = targetStep?.chapterIdx ?? 0;
            const chapterChanged = targetChap !== activeChapter;
            tutorialStepRef.current = safeStartIdx;
            tourSnapshot.current = { plans, activePlan };
            tutorialLiveRef.current = true;
            setTutorialLiveStepIdx(safeStartIdx);
            setTutorialLiveActive(true);
            switchChapter(targetChap, 360);
            if (targetStep?.needsRecovery && typeof window !== 'undefined') {
              recoverStepContext(targetStep.id, { delayMs: chapterChanged ? 380 : 0 });
            }
          }}
          onFinish={() => {
            setShowTutorial(false);
            setTutorialSeen(true);
            if (isGuestRef.current) {
              const openedGuestPopup = maybeOpenPostTutorialGuestPopup();
              if (!openedGuestPopup) maybeOpenInitialSetup();
            } else {
              maybeOpenInitialSetup();
            }
          }}
        />
      )}
      {showNotificationInbox && (
        <NotificationInboxModal
          items={visibleNotifications}
          onGroupInviteAccepted={handleNotificationGroupInviteAccepted}
          onMarkAllRead={handleMarkAllNotificationsRead}
          onDeleteItem={handleDeleteNotificationItem}
          onClearAll={handleClearAllNotifications}
          onSelectItem={handleSelectNotificationItem}
          onClose={handleCloseNotificationInbox}
        />
      )}
      {legalCenterState && (
        <LegalCenterModal
          initialTab={legalCenterState.tab}
          initialReportTarget={legalCenterState.reportTarget ?? null}
          onClose={() => setLegalCenterState(null)}
          onSubmitTakedown={handleSubmitTakedownReport}
        />
      )}
      <ScheduleNoticeApplyModal
        draft={scheduleNoticeDraft}
        plans={plans}
        activePlan={activePlan}
        onClose={() => setScheduleNoticeDraft(null)}
        onApply={handleApplyScheduleNoticePayload}
      />
      <GuestEntryPopup
        open={guestEntryPopup.open}
        variant={guestEntryPopup.variant}
        initialSubStep={guestEntryPopup.initialSubStep}
        initialUni={uni}
        initialAdmissionYear={guestAdmissionYear}
        onClose={() => {
          saveGuestSessionState({ entryPopupSeen: true });
          setGuestEntryPopup((prev) => ({ ...prev, open: false }));
        }}
        onChooseAuth={handleChooseAuthFromGuest}
        onEnterGuest={handleEnterGuest}
        onContinueGuest={handleContinueGuest}
      />
      <InitialSetupModal
        open={showInitialSetup}
        uni={uni}
        faculty={faculty}
        year={year}
        assignedCampus={assignedCampus}
        selectedCampus={selectedCampus}
        campusData={campusData}
        favoriteStations={favoriteStations}
        favoriteLines={favoriteLines}
        firstPeriodReminder={firstPeriodReminder}
        academicNoticePush={academicNoticePush}
        locationSharing={sharingDisplay}
        isGuest={isGuest}
        onSelectCampus={(campus) => {
          explicitCampusOverrideRef.current = true;
          setSelectedCampus(campus);
        }}
        onChangeFaculty={setFaculty}
        onChangeYear={setYear}
        onToggleFavoriteStation={handleToggleFavoriteStation}
        onToggleFavoriteLine={handleToggleFavoriteLine}
        onAddCustomTransitFavorite={handleAddCustomTransitFavorite}
        onReplaceTransitFavorites={handleReplaceTransitFavorites}
        onSetFirstPeriodReminder={setFirstPeriodReminder}
        onSetAcademicNoticePush={setAcademicNoticePush}
        onSetLocationSharing={changeSharing}
        onCompleteSetup={handleCompleteInitialSetup}
        onToast={showToast}
      />
      <AuthGateSheet
        open={authGate.open}
        title={authGate.title}
        reasonText={authGate.reasonText}
        onClose={() => setAuthGate({ open: false, reasonText: null })}
        onRegisterClick={() => {
          openAuthFromGuest({
            mode: 'signup',
            signupStep: 2,
            uniOverride: uni,
            admissionYearOverride: guestAdmissionYear,
          });
        }}
      />
      <GuestMigrationConflictModal
        conflict={migrationConflict}
        onChooseServer={chooseServerTimetable}
        onChooseKeepAsPlan={() => {
          void chooseAddGuestAsSeparatePlan();
        }}
      />
      <GuestTurnstileHost disabled={tutorialLiveActive} />
      <div id="komanavi-modal-root" />
      <ForegroundPushBanner
        banner={foregroundPushBanner}
        onPress={(payload) => {
          setForegroundPushBanner(null);
          applyPushNavigation(payload);
        }}
        onDismiss={() => setForegroundPushBanner(null)}
      />
      {splashPhase !== 'done' && (
        <div
          aria-live="polite"
          aria-busy={splashPhase === 'showing'}
          aria-label="コマナビを読み込み中"
          className={`absolute inset-0 z-[90] bg-[var(--kn-bg)] flex flex-col overflow-hidden select-none transition-opacity duration-[180ms] ease-out motion-reduce:transition-none ${
            splashPhase === 'exiting' ? 'opacity-0 pointer-events-none' : 'opacity-100'
          }`}
        >
          <SkeletonLoader variant="appBoot" />
        </div>
      )}
    </>
  );
}

