#import <Foundation/Foundation.h>
#import <Carbon/Carbon.h>

static NSDictionary *sourceDict(TISInputSourceRef src) {
    if (!src) return nil;
    NSString *srcID = (__bridge NSString *)TISGetInputSourceProperty(src, kTISPropertyInputSourceID);
    NSString *name = (__bridge NSString *)TISGetInputSourceProperty(src, kTISPropertyLocalizedName);
    NSString *category = (__bridge NSString *)TISGetInputSourceProperty(src, kTISPropertyInputSourceCategory);
    NSString *type = (__bridge NSString *)TISGetInputSourceProperty(src, kTISPropertyInputSourceType);
    CFBooleanRef asciiRef = TISGetInputSourceProperty(src, kTISPropertyInputSourceIsASCIICapable);
    CFBooleanRef selRef = TISGetInputSourceProperty(src, kTISPropertyInputSourceIsSelectCapable);
    NSArray *langs = (__bridge NSArray *)TISGetInputSourceProperty(src, kTISPropertyInputSourceLanguages);
    if (!srcID) return nil;
    return @{
        @"id": srcID,
        @"name": name ?: srcID,
        @"category": category ?: @"",
        @"type": type ?: @"",
        @"isAscii": @((asciiRef != NULL && CFBooleanGetValue(asciiRef))),
        @"selectable": @((selRef != NULL && CFBooleanGetValue(selRef))),
        @"languages": langs ?: @[]
    };
}

static void printJSON(id obj) {
    NSError *err = nil;
    NSData *data = [NSJSONSerialization dataWithJSONObject:obj options:0 error:&err];
    if (!data) {
        fprintf(stderr, "json error\n");
        exit(1);
    }
    fwrite(data.bytes, 1, data.length, stdout);
    fputc('\n', stdout);
}

static TISInputSourceRef copySourceByID(NSString *targetID) {
    NSDictionary *filter = @{ (__bridge NSString *)kTISPropertyInputSourceID: targetID };
    CFArrayRef list = TISCreateInputSourceList((__bridge CFDictionaryRef)filter, false);
    if (!list) return NULL;
    TISInputSourceRef found = NULL;
    if (CFArrayGetCount(list) > 0) {
        found = (TISInputSourceRef)CFArrayGetValueAtIndex(list, 0);
        CFRetain(found);
    }
    CFRelease(list);
    return found;
}

int main(int argc, const char *argv[]) {
    @autoreleasepool {
        NSString *cmd = argc > 1 ? [NSString stringWithUTF8String:argv[1]] : @"get";
        if ([cmd isEqualToString:@"get"]) {
            TISInputSourceRef cur = TISCopyCurrentKeyboardInputSource();
            NSDictionary *d = sourceDict(cur);
            if (cur) CFRelease(cur);
            printJSON(d ?: @{});
            return 0;
        }
        if ([cmd isEqualToString:@"list"]) {
            NSDictionary *filter = @{
                (__bridge NSString *)kTISPropertyInputSourceCategory: (__bridge NSString *)kTISCategoryKeyboardInputSource
            };
            CFArrayRef list = TISCreateInputSourceList((__bridge CFDictionaryRef)filter, false);
            NSMutableArray *out = [NSMutableArray array];
            if (list) {
                CFIndex count = CFArrayGetCount(list);
                for (CFIndex i = 0; i < count; i++) {
                    TISInputSourceRef src = (TISInputSourceRef)CFArrayGetValueAtIndex(list, i);
                    NSDictionary *d = sourceDict(src);
                    if (d && [d[@"selectable"] boolValue]) [out addObject:d];
                }
                CFRelease(list);
            }
            printJSON(out);
            return 0;
        }
        if ([cmd isEqualToString:@"select"] && argc > 2) {
            NSString *targetID = [NSString stringWithUTF8String:argv[2]];
            TISInputSourceRef target = copySourceByID(targetID);
            if (!target) {
                printJSON(@{ @"ok": @NO, @"error": @"not_found", @"id": targetID });
                return 2;
            }
            OSStatus status = TISSelectInputSource(target);
            CFRelease(target);
            TISInputSourceRef cur = TISCopyCurrentKeyboardInputSource();
            NSString *actual = cur ? (__bridge NSString *)TISGetInputSourceProperty(cur, kTISPropertyInputSourceID) : @"";
            if (cur) CFRelease(cur);
            printJSON(@{
                @"ok": @(status == noErr),
                @"status": @(status),
                @"requested": targetID,
                @"actual": actual ?: @""
            });
            return status == noErr ? 0 : 1;
        }
        fprintf(stderr, "Usage: input-source [get|list|select <id>]\n");
        return 1;
    }
}
