#import <CoreAudio/CoreAudio.h>
#import <CoreAudio/AudioHardwareTapping.h>
#import <CoreAudio/CATapDescription.h>
#import <Foundation/Foundation.h>
#include <fcntl.h>
#include <math.h>
#include <signal.h>
#include <stdatomic.h>
#include <stdio.h>
#include <string.h>
#include "shortcut.h"
#include <unistd.h>

static volatile sig_atomic_t stopped;
static void stopCapture(int signalNumber) { (void)signalNumber; stopped = 1; }

typedef struct {
    double rate, phase, sum;
    unsigned count;
    atomic_bool writeFailed;
} CaptureState;

static OSStatus capture(AudioObjectID device, const AudioTimeStamp *now,
                        const AudioBufferList *input, const AudioTimeStamp *inputTime,
                        AudioBufferList *output, const AudioTimeStamp *outputTime, void *client) {
    (void)device; (void)now; (void)inputTime; (void)output; (void)outputTime;
    CaptureState *state = client;
    if (!input || input->mNumberBuffers == 0 || state->writeFailed || stopped) return noErr;
    const AudioBuffer *buffer = &input->mBuffers[0];
    const float *samples = buffer->mData;
    if (!samples) return noErr;
    int16_t pcm[1024];
    unsigned used = 0;
    for (unsigned frame = 0; frame < buffer->mDataByteSize / sizeof(float); ++frame) {
        state->sum += isfinite(samples[frame]) ? samples[frame] : 0;
        state->count++;
        state->phase += 16000;
        if (state->phase < state->rate) continue;
        state->phase -= state->rate;
        double sample = fmax(-1, fmin(1, state->sum / state->count));
        pcm[used++] = (int16_t)lrint(sample * 32767);
        state->sum = 0; state->count = 0;
        if (used == sizeof pcm / sizeof *pcm) {
            if (write(STDOUT_FILENO, pcm, sizeof pcm) != sizeof pcm) {
                state->writeFailed = 1;
                return noErr;
            }
            used = 0;
        }
    }
    const size_t bytes = used * sizeof *pcm;
    if (bytes && write(STDOUT_FILENO, pcm, bytes) != (ssize_t)bytes) state->writeFailed = 1;
    return noErr;
}

int main(int argc, char **argv) {
    if (argc == 2 && strcmp(argv[1], "--shortcut") == 0) return runShortcut();
    @autoreleasepool {
        if (@available(macOS 14.4, *)) {
            signal(SIGTERM, stopCapture);
            signal(SIGINT, stopCapture);
            signal(SIGPIPE, SIG_IGN);
            int flags = fcntl(STDOUT_FILENO, F_GETFL);
            if (flags == -1 || fcntl(STDOUT_FILENO, F_SETFL, flags | O_NONBLOCK) == -1) return 1;

            CATapDescription *description = [[CATapDescription alloc] initMonoGlobalTapButExcludeProcesses:@[]];
            description.name = @"DSH Voice Gemini System Audio";
            description.privateTap = YES;
            description.muteBehavior = CATapUnmuted;
            AudioObjectID tap = kAudioObjectUnknown;
            AudioObjectID device = kAudioObjectUnknown;
            AudioDeviceIOProcID procedure = NULL;
            CaptureState state = {0};
            NSDictionary *aggregate = nil;
            const char *stage = "create Core Audio tap";
            OSStatus status = AudioHardwareCreateProcessTap(description, &tap);
            if (status != noErr) goto cleanup;

            AudioStreamBasicDescription format = {0};
            UInt32 size = sizeof format;
            AudioObjectPropertyAddress address = { kAudioTapPropertyFormat, kAudioObjectPropertyScopeGlobal, kAudioObjectPropertyElementMain };
            stage = "read tap format";
            status = AudioObjectGetPropertyData(tap, &address, 0, NULL, &size, &format);
            if (status != noErr) goto cleanup;
            if (format.mFormatID != kAudioFormatLinearPCM || !(format.mFormatFlags & kAudioFormatFlagIsFloat)
                || format.mBitsPerChannel != 32 || format.mChannelsPerFrame != 1 || format.mSampleRate < 16000) {
                status = kAudioHardwareUnsupportedOperationError;
                goto cleanup;
            }
            state.rate = format.mSampleRate;
            stage = "create private aggregate device";
            aggregate = @{
                @kAudioAggregateDeviceUIDKey: NSUUID.UUID.UUIDString,
                @kAudioAggregateDeviceNameKey: @"DSH Voice Gemini",
                @kAudioAggregateDeviceIsPrivateKey: @YES,
                @kAudioAggregateDeviceTapAutoStartKey: @NO,
                @kAudioAggregateDeviceTapListKey: @[@{
                    @kAudioSubTapUIDKey: description.UUID.UUIDString,
                    @kAudioSubTapDriftCompensationKey: @YES
                }]
            };
            status = AudioHardwareCreateAggregateDevice((__bridge CFDictionaryRef)aggregate, &device);
            if (status != noErr) goto cleanup;
            stage = "register audio callback";
            status = AudioDeviceCreateIOProcID(device, capture, &state, &procedure);
            if (status != noErr) goto cleanup;
            stage = "start audio capture (check System Audio Recording permission)";
            status = AudioDeviceStart(device, procedure);
            if (status != noErr) goto cleanup;
            fputs("READY\n", stderr);
            while (!stopped && !state.writeFailed) usleep(20000);
            AudioDeviceStop(device, procedure);

        cleanup:
            if (procedure) AudioDeviceDestroyIOProcID(device, procedure);
            if (device != kAudioObjectUnknown) AudioHardwareDestroyAggregateDevice(device);
            if (tap != kAudioObjectUnknown) AudioHardwareDestroyProcessTap(tap);
            if (status != noErr) fprintf(stderr, "Could not %s (%d).\n", stage, (int)status);
            if (state.writeFailed) fputs("The audio pipe stopped accepting samples.\n", stderr);
            return status != noErr || state.writeFailed ? 1 : 0;
        }
        fputs("System audio capture requires macOS 14.4 or newer.\n", stderr);
        return 1;
    }
}
